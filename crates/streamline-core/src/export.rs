//! Guardar el resultado de un flujo en un archivo.
//!
//! El motor principal no puede escribir fuera de la carpeta de trabajo
//! (decisión 010). Para CSV, Parquet y JSON deja una copia Parquet en esa
//! carpeta y un motor aparte, que solo puede tocar la copia y el archivo de
//! destino, escribe el resultado. Excel lo escribe la app con
//! `rust_xlsxwriter`, leyendo las filas del motor principal.

use crate::engine::{path_text, Engine, EngineConfig, EngineError};
use crate::flow::ExportFormat;
use crate::sql::{ident, string};
use serde::Serialize;
use std::path::Path;
use std::time::Instant;

/// Filas que caben en una hoja de Excel, sin contar el encabezado.
pub const EXCEL_MAX_ROWS: u64 = 1_048_575;

#[derive(Debug, Clone, Serialize)]
pub struct Exported {
    pub path: String,
    pub rows: u64,
    pub millis: f64,
}

/// Guarda el resultado de `query` (SQL que corre en el motor principal) en `out`.
pub fn export(
    main: &Engine,
    query: &str,
    out: &Path,
    format: ExportFormat,
    work_dir: &Path,
    memory_limit_mb: u64,
) -> Result<Exported, EngineError> {
    let t = Instant::now();
    let rows = main.count(query)?;
    match format {
        ExportFormat::Excel => write_excel(main, query, out, rows)?,
        _ => {
            std::fs::create_dir_all(work_dir).map_err(|e| EngineError::Other(e.to_string()))?;
            let copy = work_dir.join(format!("export-{}.parquet", std::process::id()));
            let c = path_text(&copy);
            main.execute(&format!(
                "COPY ({query}) TO {} (FORMAT parquet, COMPRESSION zstd)",
                string(&c)
            ))?;
            let result = (|| {
                let writer = Engine::open(EngineConfig {
                    memory_limit_mb,
                    temp_dir: Some(work_dir.join("tmp")),
                    allowed_paths: Some(vec![copy.clone(), out.to_path_buf()]),
                    ..Default::default()
                })?;
                let options = match format {
                    ExportFormat::Csv => "FORMAT csv, HEADER",
                    ExportFormat::Parquet => "FORMAT parquet, COMPRESSION zstd",
                    ExportFormat::Json => "FORMAT json, ARRAY true",
                    ExportFormat::Excel => unreachable!(),
                };
                writer.execute(&format!(
                    "COPY (SELECT * FROM read_parquet({})) TO {} ({options})",
                    string(&c),
                    string(&path_text(out))
                ))
            })();
            let _ = std::fs::remove_file(&copy);
            result?;
        }
    }
    Ok(Exported {
        path: path_text(out),
        rows,
        millis: t.elapsed().as_secs_f64() * 1000.0,
    })
}

/// Cómo se escribe cada columna en la hoja.
#[derive(Clone, Copy)]
enum Cell {
    Number,
    Bool,
    Text,
    /// Fecha o fecha y hora: se guardan como fecha de Excel, no como texto.
    Date(bool),
}

fn excel_err(e: rust_xlsxwriter::XlsxError) -> EngineError {
    EngineError::Other(format!("no se pudo escribir el Excel: {e}"))
}

fn write_excel(main: &Engine, query: &str, out: &Path, rows: u64) -> Result<(), EngineError> {
    use rust_xlsxwriter::{ExcelDateTime, Format, Workbook};
    if rows > EXCEL_MAX_ROWS {
        return Err(EngineError::Other(format!(
            "Excel admite hasta {EXCEL_MAX_ROWS} filas y el resultado tiene {rows}. Guárdalo como CSV o Parquet, o filtra antes."
        )));
    }
    let columns = main.describe(query)?;
    let mut kinds = Vec::new();
    let mut projection = Vec::new();
    for c in &columns {
        let id = ident(&c.name);
        let t = c.data_type.to_ascii_uppercase();
        let numeric = [
            "TINYINT",
            "SMALLINT",
            "INTEGER",
            "BIGINT",
            "HUGEINT",
            "UTINYINT",
            "USMALLINT",
            "UINTEGER",
            "UBIGINT",
            "UHUGEINT",
            "FLOAT",
            "DOUBLE",
        ]
        .contains(&t.as_str())
            || t.starts_with("DECIMAL");
        if numeric {
            kinds.push(Cell::Number);
            projection.push(format!("CAST({id} AS DOUBLE)"));
        } else if t == "BOOLEAN" {
            kinds.push(Cell::Bool);
            projection.push(id);
        } else if t == "DATE" {
            kinds.push(Cell::Date(false));
            projection.push(format!("strftime({id}, '%Y-%m-%d')"));
        } else if t.starts_with("TIMESTAMP") {
            kinds.push(Cell::Date(true));
            projection.push(format!("strftime({id}, '%Y-%m-%d %H:%M:%S')"));
        } else {
            kinds.push(Cell::Text);
            projection.push(format!("CAST({id} AS VARCHAR)"));
        }
    }

    let mut wb = Workbook::new();
    let sheet = wb.add_worksheet_with_constant_memory().map_err(excel_err)?;
    sheet.set_name("Datos").map_err(excel_err)?;
    let bold = Format::new().set_bold();
    let date_fmt = Format::new().set_num_format("yyyy-mm-dd");
    let datetime_fmt = Format::new().set_num_format("yyyy-mm-dd hh:mm:ss");
    for (i, c) in columns.iter().enumerate() {
        sheet
            .write_string_with_format(0, i as u16, &c.name, &bold)
            .map_err(excel_err)?;
    }
    let sql = format!("SELECT {} FROM ({query})", projection.join(", "));
    let conn = main.connection();
    let mut stmt = conn.prepare(&sql)?;
    let mut q = stmt.query([])?;
    let mut r: u32 = 1;
    while let Some(row) = q.next()? {
        for (i, k) in kinds.iter().enumerate() {
            let col = i as u16;
            match k {
                Cell::Number => {
                    if let Some(v) = row.get::<_, Option<f64>>(i)? {
                        sheet.write_number(r, col, v).map_err(excel_err)?;
                    }
                }
                Cell::Bool => {
                    if let Some(v) = row.get::<_, Option<bool>>(i)? {
                        sheet.write_boolean(r, col, v).map_err(excel_err)?;
                    }
                }
                Cell::Date(with_time) => {
                    if let Some(v) = row.get::<_, Option<String>>(i)? {
                        match ExcelDateTime::parse_from_str(&v) {
                            Ok(d) => {
                                let f = if *with_time { &datetime_fmt } else { &date_fmt };
                                sheet
                                    .write_datetime_with_format(r, col, &d, f)
                                    .map_err(excel_err)?;
                            }
                            // Fechas que Excel no admite (antes de 1900) quedan como texto.
                            Err(_) => {
                                sheet.write_string(r, col, &v).map_err(excel_err)?;
                            }
                        }
                    }
                }
                Cell::Text => {
                    if let Some(v) = row.get::<_, Option<String>>(i)? {
                        // Una celda de Excel guarda hasta 32 767 caracteres.
                        let v: String = v.chars().take(32_767).collect();
                        sheet.write_string(r, col, &v).map_err(excel_err)?;
                    }
                }
            }
        }
        r += 1;
    }
    wb.save(out).map_err(excel_err)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::sources;

    fn main_engine(work: &Path) -> Engine {
        Engine::open(EngineConfig {
            allowed_paths: Some(vec![]),
            allowed_dirs: vec![work.to_path_buf()],
            ..Default::default()
        })
        .unwrap()
    }

    #[test]
    fn guarda_csv_y_parquet_con_motor_limitado() {
        let dir = tempfile::tempdir().unwrap();
        let work = dir.path().join("trabajo");
        let main = main_engine(&work);
        main.execute("CREATE TABLE t AS SELECT range AS id, 'x' || range AS nombre FROM range(5)")
            .unwrap();
        let csv = dir.path().join("salida.csv");
        let r = export(
            &main,
            "SELECT * FROM t",
            &csv,
            ExportFormat::Csv,
            &work,
            512,
        )
        .unwrap();
        assert_eq!(r.rows, 5);
        let text = std::fs::read_to_string(&csv).unwrap();
        assert!(text.starts_with("id,nombre\n0,x0"));
        let pq = dir.path().join("salida.parquet");
        export(
            &main,
            "SELECT * FROM t",
            &pq,
            ExportFormat::Parquet,
            &work,
            512,
        )
        .unwrap();
        assert!(pq.exists());
        // La copia temporal no queda en la carpeta de trabajo.
        let left: Vec<_> = std::fs::read_dir(&work)
            .unwrap()
            .filter_map(|e| e.ok())
            .filter(|e| e.path().extension().is_some_and(|x| x == "parquet"))
            .collect();
        assert!(left.is_empty());
    }

    #[test]
    fn excel_de_ida_y_vuelta() {
        let dir = tempfile::tempdir().unwrap();
        let work = dir.path().join("trabajo");
        let main = main_engine(&work);
        main.execute(
            "CREATE TABLE t AS SELECT * FROM (VALUES
                (1, 'Ana, Pérez', 10.5, DATE '2026-12-19', true),
                (2, 'Luis \"Lucho\"', NULL, DATE '2026-11-03', false)
             ) v(id, nombre, monto, fecha, activo)",
        )
        .unwrap();
        let xlsx = dir.path().join("salida.xlsx");
        export(
            &main,
            "SELECT * FROM t",
            &xlsx,
            ExportFormat::Excel,
            &work,
            512,
        )
        .unwrap();

        // Lo vuelve a abrir como lo haría el nodo "Leer archivo".
        let s = sources::load(&main, &xlsx, "src_x", &work, 512, None).unwrap();
        assert_eq!(s.rows, 2);
        assert_eq!(s.sheets, vec!["Datos".to_string()]);
        let p = main.page("SELECT * FROM src_x ORDER BY id", 0, 10).unwrap();
        let names: Vec<&str> = p.columns.iter().map(|c| c.name.as_str()).collect();
        assert_eq!(names, ["id", "nombre", "monto", "fecha", "activo"]);
        assert_eq!(p.rows[0][1], serde_json::json!("Ana, Pérez"));
        assert_eq!(p.rows[1][1], serde_json::json!("Luis \"Lucho\""));
        assert_eq!(p.columns[3].data_type, "DATE");
    }
}
