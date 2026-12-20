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
}

/// Formato según la extensión del archivo.
pub fn format_of(path: &Path) -> Option<FileFormat> {
    match path.extension()?.to_str()?.to_ascii_lowercase().as_str() {
        "csv" | "tsv" | "txt" => Some(FileFormat::Csv),
        "parquet" | "pq" => Some(FileFormat::Parquet),
        "json" | "jsonl" | "ndjson" => Some(FileFormat::Json),
        _ => None,
    }
}

pub fn reader_sql(path: &str, format: &FileFormat) -> String {
    let f = match format {
        FileFormat::Csv => "read_csv",
        FileFormat::Parquet => "read_parquet",
        FileFormat::Json => "read_json",
    };
    format!("{f}({})", string(path))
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
) -> Result<Source, EngineError> {
    let t = Instant::now();
    let format = format_of(path).ok_or_else(|| {
        EngineError::Other("formato no soportado: usa CSV, JSON o Parquet".into())
    })?;
    std::fs::create_dir_all(work_dir).map_err(|e| EngineError::Other(e.to_string()))?;
    let copy: PathBuf = work_dir.join(format!("{table}.parquet"));
    let p = path_text(path);
    let c = path_text(&copy);

    {
        let loader = Engine::open(EngineConfig {
            memory_limit_mb,
            temp_dir: Some(work_dir.join("tmp")),
            allowed_paths: Some(vec![path.to_path_buf(), copy.clone()]),
            ..Default::default()
        })?;
        loader.execute(&format!(
            "COPY (SELECT * FROM {}) TO {} (FORMAT parquet, COMPRESSION zstd)",
            reader_sql(&p, &format),
            string(&c)
        ))?;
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
        let s = load(&main, &csv, "src_1", &work, 512).unwrap();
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
        assert!(load(&main, &f, "src_1", dir.path(), 512).is_err());
    }
}
