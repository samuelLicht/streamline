//! Carga de archivos del usuario.
//!
//! El motor principal no puede leer archivos sueltos (decisión 010). Para cada
//! archivo que elige el usuario se abre un motor aparte que solo puede leer ese
//! archivo y escribir una copia en Parquet dentro de la carpeta de trabajo. El
//! motor principal carga esa copia en una tabla, y desde ahí salen todas las
//! vistas previas (decisión 012).

use crate::engine::{path_text, Engine, EngineConfig, EngineError};
use crate::flow::FileFormat;
use crate::sql::{ident, string};
use serde::Serialize;
use std::path::{Path, PathBuf};
use std::time::Instant;

#[derive(Debug, Clone, Serialize)]
pub struct Source {
    /// Nombre de la tabla en el motor principal.
    pub table: String,
    pub path: String,
    pub format: FileFormat,
    pub rows: u64,
    pub columns: Vec<crate::engine::Column>,
    pub millis: f64,
    /// Hojas del archivo, solo para Excel.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub sheets: Vec<String>,
    /// Hoja cargada, solo para Excel.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub sheet: Option<String>,
}

/// Formato según la extensión del archivo.
pub fn format_of(path: &Path) -> Option<FileFormat> {
    match path.extension()?.to_str()?.to_ascii_lowercase().as_str() {
        "csv" | "tsv" | "txt" => Some(FileFormat::Csv),
        "parquet" | "pq" => Some(FileFormat::Parquet),
        "json" | "jsonl" | "ndjson" => Some(FileFormat::Json),
        "xlsx" | "xlsm" | "xls" | "xlsb" | "ods" => Some(FileFormat::Excel),
        _ => None,
    }
}

pub fn reader_sql(path: &str, format: &FileFormat) -> String {
    let f = match format {
        FileFormat::Csv => "read_csv",
        FileFormat::Parquet => "read_parquet",
        FileFormat::Json => "read_json",
        // Los Excel se pasan antes a CSV (ver `excel_to_csv`).
        FileFormat::Excel => "read_csv",
    };
    format!("{f}({})", string(path))
}

/// Escribe una celda como campo de CSV, con comillas cuando hace falta.
fn csv_field(out: &mut String, text: &str) {
    if text.contains([',', '"', '\n', '\r']) {
        out.push('"');
        out.push_str(&text.replace('"', "\"\""));
        out.push('"');
    } else {
        out.push_str(text);
    }
}

/// Pasa una hoja de Excel (o LibreOffice) a CSV. Devuelve las hojas del
/// archivo y la hoja que se usó. Las fechas salen en formato ISO para que
/// DuckDB las reconozca como fechas.
pub fn excel_to_csv(
    path: &Path,
    sheet: Option<&str>,
    out: &Path,
) -> Result<(Vec<String>, String), EngineError> {
    use calamine::{open_workbook_auto, Data, Reader};
    let other = |e: String| EngineError::Other(e);
    let mut wb =
        open_workbook_auto(path).map_err(|e| other(format!("no se pudo abrir el Excel: {e}")))?;
    let names = wb.sheet_names().to_vec();
    let name = match sheet {
        Some(s) if !s.trim().is_empty() => names
            .iter()
            .find(|n| n.as_str() == s)
            .cloned()
            .ok_or_else(|| other(format!("el archivo no tiene la hoja {s}")))?,
        _ => names
            .first()
            .cloned()
            .ok_or_else(|| other("el archivo no tiene hojas".into()))?,
    };
    let range = wb
        .worksheet_range(&name)
        .map_err(|e| other(format!("no se pudo leer la hoja {name}: {e}")))?;
    let mut text = String::new();
    let mut header = true;
    let mut width = 0;
    for row in range.rows() {
        if header {
            // Encabezados vacíos o repetidos reciben un nombre propio.
            let mut seen = std::collections::HashSet::new();
            width = row.len();
            for (i, cell) in row.iter().enumerate() {
                let mut h = cell.to_string().trim().to_string();
                if h.is_empty() {
                    h = format!("columna_{}", i + 1);
                }
                let base = h.clone();
                let mut n = 2;
                while !seen.insert(h.to_lowercase()) {
                    h = format!("{base}_{n}");
                    n += 1;
                }
                if i > 0 {
                    text.push(',');
                }
                csv_field(&mut text, &h);
            }
            text.push('\n');
            header = false;
            continue;
        }
        if row.iter().all(|c| matches!(c, Data::Empty)) {
            continue;
        }
        for i in 0..width {
            if i > 0 {
                text.push(',');
            }
            let v = match row.get(i).unwrap_or(&Data::Empty) {
                Data::Empty | Data::Error(_) => String::new(),
                Data::Int(n) => n.to_string(),
                Data::Float(f) => f.to_string(),
                Data::Bool(b) => b.to_string(),
                Data::String(s) => s.clone(),
                Data::DateTimeIso(s) | Data::DurationIso(s) => s.clone(),
                Data::DateTime(d) => match d.as_datetime() {
                    Some(dt) if dt.format("%H:%M:%S").to_string() == "00:00:00" => {
                        dt.format("%Y-%m-%d").to_string()
                    }
                    Some(dt) => dt.format("%Y-%m-%d %H:%M:%S").to_string(),
                    None => d.as_f64().to_string(),
                },
            };
            csv_field(&mut text, &v);
        }
        text.push('\n');
    }
    if header {
        return Err(other(format!("la hoja {name} está vacía")));
    }
    std::fs::write(out, text).map_err(|e| other(e.to_string()))?;
    Ok((names, name))
}

/// Carga `path` en la tabla `table` del motor principal.
///
/// `work_dir` debe estar entre las carpetas permitidas del motor principal.
pub fn load(
    main: &Engine,
    path: &Path,
    table: &str,
    work_dir: &Path,
    memory_limit_mb: u64,
    sheet: Option<&str>,
) -> Result<Source, EngineError> {
    let t = Instant::now();
    let format = format_of(path).ok_or_else(|| {
        EngineError::Other("formato no soportado: usa CSV, Excel, JSON o Parquet".into())
    })?;
    std::fs::create_dir_all(work_dir).map_err(|e| EngineError::Other(e.to_string()))?;
    let copy: PathBuf = work_dir.join(format!("{table}.parquet"));
    let p = path_text(path);
    let c = path_text(&copy);

    // Un Excel se pasa primero a CSV dentro de la carpeta de trabajo.
    let mut sheets = Vec::new();
    let mut used_sheet = None;
    let excel_csv = work_dir.join(format!("{table}.excel.csv"));
    let read_path: PathBuf = if format == FileFormat::Excel {
        let (names, name) = excel_to_csv(path, sheet, &excel_csv)?;
        sheets = names;
        used_sheet = Some(name);
        excel_csv.clone()
    } else {
        path.to_path_buf()
    };

    {
        let loader = Engine::open(EngineConfig {
            memory_limit_mb,
            temp_dir: Some(work_dir.join("tmp")),
            allowed_paths: Some(vec![read_path.clone(), copy.clone()]),
            ..Default::default()
        })?;
        let result = loader.execute(&format!(
            "COPY (SELECT * FROM {}) TO {} (FORMAT parquet, COMPRESSION zstd)",
            reader_sql(&path_text(&read_path), &format),
            string(&c)
        ));
        let _ = std::fs::remove_file(&excel_csv);
        result?;
    }

    main.execute(&format!(
        "CREATE OR REPLACE TABLE {} AS SELECT * FROM read_parquet({})",
        ident(table),
        string(&c)
    ))?;
    let _ = std::fs::remove_file(&copy);

    let sql = format!("SELECT * FROM {}", ident(table));
    Ok(Source {
        table: table.to_string(),
        path: p,
        format,
        rows: main.count(&sql)?,
        columns: main.describe(&sql)?,
        millis: t.elapsed().as_secs_f64() * 1000.0,
        sheets,
        sheet: used_sheet,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn carga_csv_con_motor_limitado() {
        let dir = tempfile::tempdir().unwrap();
        let work = dir.path().join("trabajo");
        let csv = dir.path().join("clientes.csv");
        std::fs::write(&csv, "id,nombre\n1,Ana\n2,Luis\n2,Luis\n").unwrap();
        let main = Engine::open(EngineConfig {
            allowed_paths: Some(vec![]),
            allowed_dirs: vec![work.clone()],
            ..Default::default()
        })
        .unwrap();
        // El motor principal no lee el archivo directo...
        assert!(main
            .count(&format!("SELECT * FROM read_csv('{}')", path_text(&csv)))
            .is_err());
        // ...pero sí lo carga por el motor aparte.
        let s = load(&main, &csv, "src_1", &work, 512, None).unwrap();
        assert_eq!(s.rows, 3);
        assert_eq!(s.columns.len(), 2);
        assert!(
            !work.join("src_1.parquet").exists(),
            "la copia temporal se borra"
        );
    }

    #[test]
    fn rechaza_formatos_desconocidos() {
        let dir = tempfile::tempdir().unwrap();
        let f = dir.path().join("x.exe");
        std::fs::write(&f, "x").unwrap();
        let main = Engine::open(EngineConfig::default()).unwrap();
        assert!(load(&main, &f, "src_1", dir.path(), 512, None).is_err());
    }
}
