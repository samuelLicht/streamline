use crate::AppState;
use serde::Serialize;
use std::path::PathBuf;
use std::time::Instant;
use streamline_core::chart::{chart_sql, ChartSpec, DashFilter};
use streamline_core::engine::Column;
use streamline_core::export::{export, Exported};
use streamline_core::formula::{self, FormulaError};
use streamline_core::profile::{profile, Profile};
use streamline_core::sources::{load, Source};
use streamline_core::{Engine, EngineConfig, Flow, Mode, Page};
use tauri::State;

type R<T> = Result<T, String>;
fn err(e: impl ToString) -> String {
    e.to_string()
}

/// Memoria para DuckDB. La medida de la RAM del equipo llega en una fase
/// siguiente; 3 GB es seguro en un portátil de 8 GB.
pub fn memory_limit_mb() -> u64 {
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
    let e = state.engine.lock().map_err(err)?;
    Ok(EngineInfo {
        duckdb: e.version().map_err(err)?,
        app: env!("CARGO_PKG_VERSION").into(),
        memory_limit_mb: e.config().memory_limit_mb,
    })
}

#[derive(Serialize)]
pub struct Loaded {
    pub source: Source,
    pub profile: Profile,
}

fn load_into_state(
    path: &std::path::Path,
    sheet: Option<&str>,
    state: &State<AppState>,
) -> R<Loaded> {
    let e = state.engine.lock().map_err(err)?;
    let mut sources = state.sources.lock().map_err(err)?;
    let table = format!("src_{}", sources.len() + 1);
    let source = load(&e, path, &table, &state.work_dir, memory_limit_mb(), sheet).map_err(err)?;
    let profile = profile(&e, &table).map_err(err)?;
    sources.insert(table, source.path.clone());
    Ok(Loaded { source, profile })
}

/// Carga un archivo que el usuario eligió en el diálogo.
#[tauri::command]
pub fn source_load(path: String, sheet: Option<String>, state: State<AppState>) -> R<Loaded> {
    let p = PathBuf::from(&path);
    if !p.is_file() {
        return Err(format!("no encuentro el archivo {path}"));
    }
    load_into_state(&p, sheet.as_deref(), &state)
}

fn check_table(table: &str, state: &State<AppState>) -> R<()> {
    if state.sources.lock().map_err(err)?.contains_key(table) {
        Ok(())
    } else {
        Err("ese archivo ya no está cargado; vuelve a abrirlo".into())
    }
}

#[tauri::command]
pub fn source_profile(table: String, state: State<AppState>) -> R<Profile> {
    check_table(&table, &state)?;
    let e = state.engine.lock().map_err(err)?;
    profile(&e, &table).map_err(err)
}

#[derive(Serialize)]
pub struct Demo {
    pub loaded: Loaded,
    pub generate_millis: f64,
}

/// Crea los datos de prueba (ventas inventadas) y los carga como cualquier archivo.
#[tauri::command]
pub fn demo_generate(rows: u64, state: State<AppState>) -> R<Demo> {
    let rows = rows.clamp(1_000, 20_000_000);
    let path = state.data_dir.join(format!("ventas_demo_{rows}.csv"));
    let t = Instant::now();
    if !path.exists() {
        let gen = Engine::open(EngineConfig {
            allowed_paths: Some(vec![path.clone()]),
            ..Default::default()
        })
        .map_err(err)?;
        let p = path.to_string_lossy().replace('\\', "/");
        gen.execute(&streamline_core::demo::generator_sql(rows, &p))
            .map_err(err)?;
    }
    let generate_millis = t.elapsed().as_secs_f64() * 1000.0;
    Ok(Demo {
        loaded: load_into_state(&path, None, &state)?,
        generate_millis,
    })
}

#[tauri::command]
pub fn demo_flow(path: String, table: String) -> Flow {
    let mut f = streamline_core::demo::flow(&path);
    if let Some(n) = f.nodes.first_mut() {
        if let streamline_core::NodeKind::ReadFile { source, .. } = &mut n.kind {
            *source = Some(table);
        }
    }
    f
}

/// SQL legible del nodo (lo que muestra "Ver el SQL").
#[tauri::command]
pub fn flow_sql(flow: Flow, target: String) -> R<String> {
    // Para "Guardar archivo" muestra el COPY completo.
    flow.export_sql(&target).map_err(err)
}

fn exec_sql(flow: &Flow, target: &str, state: &State<AppState>) -> R<String> {
    let sources = state.sources.lock().map_err(err)?;
    for n in &flow.nodes {
        if let streamline_core::NodeKind::ReadFile { source, .. } = &n.kind {
            match source {
                Some(t) if sources.contains_key(t) => {}
                _ => return Err(format!("el nodo {} necesita un archivo cargado", n.id)),
            }
        }
    }
    flow.compile_mode(target, Mode::Execute).map_err(err)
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
    let sql = exec_sql(&flow, &target, &state)?;
    let e = state.engine.lock().map_err(err)?;
    let t = Instant::now();
    let data = e.page(&sql, offset, limit.min(1000)).map_err(err)?;
    Ok(Timed {
        data,
        millis: t.elapsed().as_secs_f64() * 1000.0,
    })
}

#[tauri::command]
pub fn flow_columns(flow: Flow, target: String, state: State<AppState>) -> R<Vec<Column>> {
    let sql = exec_sql(&flow, &target, &state)?;
    let e = state.engine.lock().map_err(err)?;
    e.describe(&sql).map_err(err)
}

#[tauri::command]
pub fn flow_count(flow: Flow, target: String, state: State<AppState>) -> R<Timed<u64>> {
    let sql = exec_sql(&flow, &target, &state)?;
    let e = state.engine.lock().map_err(err)?;
    let t = Instant::now();
    let data = e.count(&sql).map_err(err)?;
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

/// Páginas de una tabla cargada, para la cuadrícula.
#[tauri::command]
pub fn table_page(
    table: String,
    offset: u64,
    limit: u64,
    state: State<AppState>,
) -> R<Timed<TablePage>> {
    check_table(&table, &state)?;
    let sql = format!("SELECT * FROM {}", streamline_core::sql::ident(&table));
    let e = state.engine.lock().map_err(err)?;
    let t = Instant::now();
    let page = e.page(&sql, offset, limit.min(1000)).map_err(err)?;
    let total = e.count(&sql).map_err(err)?;
    Ok(Timed {
        data: TablePage { page, total },
        millis: t.elapsed().as_secs_f64() * 1000.0,
    })
}

/// Guarda un texto (informe HTML o SQL) donde el usuario eligió en el diálogo.
#[tauri::command]
pub fn save_text_file(path: String, contents: String) -> R<()> {
    std::fs::write(path, contents).map_err(err)
}

/// Guarda el resultado del nodo "Guardar archivo" en la ruta que tiene configurada.
#[tauri::command]
pub fn flow_export(flow: Flow, target: String, state: State<AppState>) -> R<Exported> {
    let node = flow
        .nodes
        .iter()
        .find(|n| n.id == target)
        .ok_or("ese nodo no existe")?;
    let streamline_core::NodeKind::Export { path, format } = &node.kind else {
        return Err("ese nodo no guarda archivos".into());
    };
    let out = PathBuf::from(path);
    // Solo escribe archivos del tipo elegido, en una carpeta que ya existe.
    let ext_ok = out
        .extension()
        .and_then(|e| e.to_str())
        .is_some_and(|e| e.eq_ignore_ascii_case(format.extension()));
    if !out.is_absolute() || !ext_ok {
        return Err(format!(
            "elige dónde guardar el archivo .{}",
            format.extension()
        ));
    }
    if !out.parent().is_some_and(|p| p.is_dir()) {
        return Err("la carpeta de destino no existe".into());
    }
    let sql = exec_sql(&flow, &target, &state)?;
    let e = state.engine.lock().map_err(err)?;
    export(&e, &sql, &out, *format, &state.work_dir, memory_limit_mb()).map_err(err)
}

#[derive(Serialize)]
pub struct FormulaCheck {
    pub sql: Option<String>,
    pub error: Option<FormulaError>,
}

/// Revisa una fórmula mientras se escribe.
#[tauri::command]
pub fn formula_check(expr: String, columns: Vec<String>) -> FormulaCheck {
    match formula::to_sql(&expr, Some(&columns)) {
        Ok(sql) => FormulaCheck {
            sql: Some(sql),
            error: None,
        },
        Err(e) => FormulaCheck {
            sql: None,
            error: Some(e),
        },
    }
}

/// Funciones de las fórmulas, para el autocompletado y la ayuda.
#[tauri::command]
pub fn formula_functions() -> &'static [formula::FunctionInfo] {
    formula::FUNCTIONS
}

/// Lee un flujo guardado (.streamline). Solo esa extensión y hasta 5 MB.
#[tauri::command]
pub fn flow_file_open(path: String) -> R<String> {
    let p = PathBuf::from(&path);
    let ok = p
        .extension()
        .and_then(|e| e.to_str())
        .is_some_and(|e| e.eq_ignore_ascii_case("streamline"));
    if !ok {
        return Err("solo se abren flujos .streamline".into());
    }
    let meta = std::fs::metadata(&p).map_err(err)?;
    if meta.len() > 5 * 1024 * 1024 {
        return Err("el archivo es demasiado grande para ser un flujo".into());
    }
    std::fs::read_to_string(&p).map_err(err)
}

/// Datos de un gráfico del tablero, ya agrupados o muestreados por el motor.
#[tauri::command]
pub fn chart_data(
    flow: Flow,
    spec: ChartSpec,
    filters: Vec<DashFilter>,
    state: State<AppState>,
) -> R<Timed<Page>> {
    let node_sql = exec_sql(&flow, &spec.node, &state)?;
    let e = state.engine.lock().map_err(err)?;
    let columns: Vec<String> = e
        .describe(&node_sql)
        .map_err(err)?
        .into_iter()
        .map(|c| c.name)
        .collect();
    let sql = chart_sql(&node_sql, &spec, &filters, &columns)?;
    let t = Instant::now();
    let data = e.page(&sql, 0, 2000).map_err(err)?;
    Ok(Timed {
        data,
        millis: t.elapsed().as_secs_f64() * 1000.0,
    })
}
