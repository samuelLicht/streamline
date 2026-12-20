//! Conexión con DuckDB y lectura de resultados por páginas.

use duckdb::types::ValueRef;
use duckdb::{Config, Connection};
use serde::Serialize;
use std::path::{Path, PathBuf};

#[derive(Debug, thiserror::Error)]
pub enum EngineError {
    #[error("error del motor: {0}")]
    Duck(#[from] duckdb::Error),
    #[error(transparent)]
    Flow(#[from] crate::flow::FlowError),
    #[error("{0}")]
    Other(String),
}

/// Ajustes del motor. Los valores por defecto sirven para un portátil de 8 GB.
#[derive(Debug, Clone)]
pub struct EngineConfig {
    /// Memoria máxima que DuckDB puede usar antes de pasar a disco.
    pub memory_limit_mb: u64,
    /// Carpeta para lo que no cabe en memoria.
    pub temp_dir: Option<PathBuf>,
    /// Hilos de trabajo (`None` = los que tenga el equipo).
    pub threads: Option<u32>,
    /// Si es `Some`, DuckDB solo puede leer y escribir estas rutas (y `allowed_dirs`).
    pub allowed_paths: Option<Vec<PathBuf>>,
    /// Carpetas permitidas cuando el acceso está limitado.
    pub allowed_dirs: Vec<PathBuf>,
}

impl Default for EngineConfig {
    fn default() -> Self {
        Self {
            memory_limit_mb: 2048,
            temp_dir: None,
            threads: None,
            allowed_paths: None,
            allowed_dirs: Vec::new(),
        }
    }
}

#[derive(Debug, Clone, Serialize)]
pub struct Column {
    pub name: String,
    pub data_type: String,
}

/// Una página de resultados lista para la tabla de la interfaz.
#[derive(Debug, Clone, Serialize)]
pub struct Page {
    pub columns: Vec<Column>,
    pub rows: Vec<Vec<serde_json::Value>>,
    pub offset: u64,
}

pub struct Engine {
    conn: Connection,
    config: EngineConfig,
}

pub(crate) fn path_text(p: &Path) -> String {
    p.to_string_lossy().replace('\\', "/")
}

/// Carpeta con barra final, como la espera `allowed_directories`.
fn dir_text(p: &Path) -> String {
    let t = path_text(p);
    if t.ends_with('/') {
        t
    } else {
        format!("{t}/")
    }
}

impl Engine {
    pub fn open(config: EngineConfig) -> Result<Self, EngineError> {
        let mut cfg = Config::default()
            .max_memory(&format!("{}MB", config.memory_limit_mb))?
            .enable_autoload_extension(false)?;
        if let Some(t) = config.threads {
            cfg = cfg.threads(t as i64)?;
        }
        let conn = Connection::open_in_memory_with_flags(cfg)?;
        conn.execute_batch("SET autoinstall_known_extensions = false;")?;
        if let Some(dir) = &config.temp_dir {
            std::fs::create_dir_all(dir).map_err(|e| EngineError::Other(e.to_string()))?;
            conn.execute_batch(&format!(
                "SET temp_directory = {};",
                crate::sql::string(&path_text(dir))
            ))?;
        }
        if let Some(paths) = &config.allowed_paths {
            let list: Vec<String> = paths
                .iter()
                .map(|p| crate::sql::string(&path_text(p)))
                .collect();
            let mut dirs: Vec<String> = config
                .allowed_dirs
                .iter()
                .map(|d| crate::sql::string(&dir_text(d)))
                .collect();
            if let Some(dir) = &config.temp_dir {
                dirs.push(crate::sql::string(&dir_text(dir)));
            }
            conn.execute_batch(&format!(
                "SET allowed_paths = [{}]; SET allowed_directories = [{}]; SET enable_external_access = false;",
                list.join(", "),
                dirs.join(", ")
            ))?;
        }
        Ok(Self { conn, config })
    }

    pub fn config(&self) -> &EngineConfig {
        &self.config
    }

    pub fn version(&self) -> Result<String, EngineError> {
        Ok(self.conn.query_row("SELECT version()", [], |r| r.get(0))?)
    }

    pub fn connection(&self) -> &Connection {
        &self.conn
    }

    /// Columnas y tipos de una consulta, sin ejecutarla entera.
    pub fn describe(&self, sql: &str) -> Result<Vec<Column>, EngineError> {
        let mut stmt = self.conn.prepare(&format!("DESCRIBE ({sql})"))?;
        let rows = stmt.query_map([], |r| {
            Ok(Column {
                name: r.get::<_, String>(0)?,
                data_type: r.get::<_, String>(1)?,
            })
        })?;
        Ok(rows.collect::<Result<_, _>>()?)
    }

    /// Una página de la consulta: `limit` filas desde `offset`.
    pub fn page(&self, sql: &str, offset: u64, limit: u64) -> Result<Page, EngineError> {
        let columns = self.describe(sql)?;
        let projection: Vec<String> = columns.iter().map(display_expr).collect();
        let q = format!(
            "SELECT {} FROM ({sql}) LIMIT {limit} OFFSET {offset}",
            if projection.is_empty() {
                "*".to_string()
            } else {
                projection.join(", ")
            }
        );
        let mut stmt = self.conn.prepare(&q)?;
        let n = columns.len();
        let mut rows_out = Vec::new();
        let mut rows = stmt.query([])?;
        while let Some(row) = rows.next()? {
            let mut out = Vec::with_capacity(n);
            for i in 0..n {
                out.push(value_to_json(row.get_ref(i)?));
            }
            rows_out.push(out);
        }
        Ok(Page {
            columns,
            rows: rows_out,
            offset,
        })
    }

    /// Cantidad de filas del resultado.
    pub fn count(&self, sql: &str) -> Result<u64, EngineError> {
        let n: i64 = self
            .conn
            .query_row(&format!("SELECT count(*) FROM ({sql})"), [], |r| r.get(0))?;
        Ok(n as u64)
    }

    pub fn execute(&self, sql: &str) -> Result<(), EngineError> {
        self.conn.execute_batch(sql)?;
        Ok(())
    }
}

/// Expresión para mostrar una columna: números grandes y decimales como DOUBLE,
/// fechas, horas, listas y demás como texto con el formato de DuckDB.
fn display_expr(c: &Column) -> String {
    let id = crate::sql::ident(&c.name);
    let t = c.data_type.to_ascii_uppercase();
    let simple = [
        "BOOLEAN",
        "TINYINT",
        "SMALLINT",
        "INTEGER",
        "BIGINT",
        "UTINYINT",
        "USMALLINT",
        "UINTEGER",
        "UBIGINT",
        "FLOAT",
        "DOUBLE",
        "VARCHAR",
    ];
    if simple.contains(&t.as_str()) {
        id
    } else if t == "HUGEINT" || t == "UHUGEINT" || t.starts_with("DECIMAL") {
        format!("CAST({id} AS DOUBLE) AS {id}")
    } else {
        format!("CAST({id} AS VARCHAR) AS {id}")
    }
}

fn value_to_json(v: ValueRef<'_>) -> serde_json::Value {
    use serde_json::Value as J;
    match v {
        ValueRef::Null => J::Null,
        ValueRef::Boolean(b) => J::Bool(b),
        ValueRef::TinyInt(i) => J::from(i),
        ValueRef::SmallInt(i) => J::from(i),
        ValueRef::Int(i) => J::from(i),
        ValueRef::BigInt(i) => J::from(i),
        ValueRef::UTinyInt(i) => J::from(i),
        ValueRef::USmallInt(i) => J::from(i),
        ValueRef::UInt(i) => J::from(i),
        ValueRef::UBigInt(i) => J::from(i),
        ValueRef::Float(f) => serde_json::Number::from_f64(f as f64)
            .map(J::Number)
            .unwrap_or(J::Null),
        ValueRef::Double(f) => serde_json::Number::from_f64(f)
            .map(J::Number)
            .unwrap_or(J::Null),
        ValueRef::Text(t) => J::String(String::from_utf8_lossy(t).into_owned()),
        other => J::String(
            format!("{:?}", other.to_owned())
                .chars()
                .take(200)
                .collect(),
        ),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn abre_y_responde() {
        let e = Engine::open(EngineConfig::default()).unwrap();
        assert!(e.version().unwrap().starts_with('v'));
    }

    #[test]
    fn pagina_y_cuenta() {
        let e = Engine::open(EngineConfig::default()).unwrap();
        let sql = "SELECT range AS n, 'fila ' || range AS t FROM range(1000)";
        assert_eq!(e.count(sql).unwrap(), 1000);
        let p = e.page(sql, 990, 20).unwrap();
        assert_eq!(p.rows.len(), 10);
        assert_eq!(p.columns[0].name, "n");
        assert_eq!(p.rows[0][0], serde_json::json!(990));
    }

    #[test]
    fn muestra_tipos_especiales() {
        let e = Engine::open(EngineConfig::default()).unwrap();
        let p = e
            .page("SELECT sum(range) AS s, DATE '2026-12-19' AS d, 1.25::DECIMAL(5,2) AS m, [1, 2] AS l FROM range(10)", 0, 1)
            .unwrap();
        assert_eq!(p.rows[0][0], serde_json::json!(45.0));
        assert_eq!(p.rows[0][1], serde_json::json!("2026-12-19"));
        assert_eq!(p.rows[0][2], serde_json::json!(1.25));
        assert_eq!(p.rows[0][3], serde_json::json!("[1, 2]"));
    }
}
