use crate::AppState;
use serde::Serialize;
use std::time::Instant;
use streamline_core::{Flow, Page};
use tauri::State;

type R<T> = Result<T, String>;

/// Memoria para DuckDB: la mitad de la RAM, con un tope de 8 GB y un piso de 1 GB.
pub fn memory_limit_mb() -> u64 {
    // Sin dependencias extra: el motor ya limita la memoria y usa disco si hace falta.
    // La medida real de la RAM llega en la fase 1; por ahora un valor seguro para 8 GB.
    3072
}

#[derive(Serialize)]
pub struct EngineInfo {
    pub duckdb: String,
    pub app: String,
    pub memory_limit_mb: u64,
}

#[tauri::command]
pub fn engine_info(state: State<AppState>) -> R<EngineInfo> {
    let e = state.engine.lock().map_err(|e| e.to_string())?;
    Ok(EngineInfo {
        duckdb: e.version().map_err(|e| e.to_string())?,
        app: env!("CARGO_PKG_VERSION").into(),
        memory_limit_mb: e.config().memory_limit_mb,
    })
}

#[derive(Serialize)]
pub struct Generated {
    pub path: String,
    pub rows: u64,
    pub millis: f64,
    pub megabytes: f64,
}

/// Crea los datos de ejemplo de las pruebas y los carga en la tabla `demo`.
#[tauri::command]
pub fn demo_generate(rows: u64, state: State<AppState>) -> R<Generated> {
    let rows = rows.clamp(1_000, 20_000_000);
    let path = state.data_dir.join(format!("ventas_demo_{rows}.csv"));
    let p = path.to_string_lossy().replace('\\', "/");
    let e = state.engine.lock().map_err(|e| e.to_string())?;
    let t = Instant::now();
    if !path.exists() {
        e.execute(&streamline_core::demo::generator_sql(rows, &p))
            .map_err(|e| e.to_string())?;
    }
    e.execute(&format!(
        "CREATE OR REPLACE TABLE demo AS SELECT * FROM read_csv({})",
        streamline_core::sql::string(&p)
    ))
    .map_err(|e| e.to_string())?;
    Ok(Generated {
        path: p,
        rows,
        millis: t.elapsed().as_secs_f64() * 1000.0,
        megabytes: std::fs::metadata(&path).map(|m| m.len()).unwrap_or(0) as f64 / 1e6,
    })
}

#[tauri::command]
pub fn demo_flow(path: String) -> Flow {
    streamline_core::demo::flow(&path)
}

#[tauri::command]
pub fn flow_sql(flow: Flow, target: String) -> R<String> {
    flow.compile(&target).map_err(|e| e.to_string())
}

#[derive(Serialize)]
pub struct Timed<T> {
    pub data: T,
    pub millis: f64,
}

#[tauri::command]
pub fn flow_page(
    flow: Flow,
    target: String,
    offset: u64,
    limit: u64,
    state: State<AppState>,
) -> R<Timed<Page>> {
    let sql = flow.compile(&target).map_err(|e| e.to_string())?;
    let e = state.engine.lock().map_err(|e| e.to_string())?;
    let t = Instant::now();
    let data = e
        .page(&sql, offset, limit.min(1000))
        .map_err(|e| e.to_string())?;
    Ok(Timed {
        data,
        millis: t.elapsed().as_secs_f64() * 1000.0,
    })
}

#[derive(Serialize)]
pub struct TablePage {
    pub page: Page,
    pub total: u64,
}

/// Páginas de la tabla `demo` para la cuadrícula (prueba 4).
#[tauri::command]
pub fn table_page(offset: u64, limit: u64, state: State<AppState>) -> R<Timed<TablePage>> {
    let e = state.engine.lock().map_err(|e| e.to_string())?;
    let t = Instant::now();
    let page = e
        .page("SELECT * FROM demo", offset, limit.min(1000))
        .map_err(|e| e.to_string())?;
    let total = e.count("SELECT * FROM demo").map_err(|e| e.to_string())?;
    Ok(Timed {
        data: TablePage { page, total },
        millis: t.elapsed().as_secs_f64() * 1000.0,
    })
}

/// Guarda un texto (el informe HTML de prueba) donde el usuario eligió.
#[tauri::command]
pub fn save_text_file(path: String, contents: String) -> R<()> {
    std::fs::write(path, contents).map_err(|e| e.to_string())
}
