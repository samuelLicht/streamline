mod commands;
mod update;

use std::collections::HashMap;
use std::sync::Mutex;
use streamline_core::{Engine, EngineConfig};
use tauri::Manager;

pub struct AppState {
    pub engine: Mutex<Engine>,
    pub data_dir: std::path::PathBuf,
    pub work_dir: std::path::PathBuf,
    /// Archivos cargados: tabla del motor → ruta original.
    pub sources: Mutex<HashMap<String, String>>,
}

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            let data_dir = app.path().app_data_dir()?;
            let work_dir = data_dir.join("trabajo");
            std::fs::create_dir_all(&work_dir)?;
            // El motor principal no puede leer ni escribir fuera de su carpeta de trabajo.
            let engine = Engine::open(EngineConfig {
                memory_limit_mb: commands::memory_limit_mb(),
                temp_dir: Some(work_dir.join("tmp")),
                allowed_paths: Some(vec![]),
                allowed_dirs: vec![work_dir.clone()],
                ..Default::default()
            })
            .map_err(|e| Box::<dyn std::error::Error>::from(e.to_string()))?;
            app.manage(AppState {
                engine: Mutex::new(engine),
                data_dir,
                work_dir,
                sources: Mutex::new(HashMap::new()),
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::engine_info,
            commands::source_load,
            commands::source_profile,
            commands::demo_generate,
            commands::demo_flow,
            commands::flow_sql,
            commands::flow_page,
            commands::flow_columns,
            commands::flow_count,
            commands::table_page,
            commands::save_text_file,
            commands::flow_export,
            commands::formula_check,
            commands::formula_functions,
            commands::flow_file_open,
            commands::chart_data,
            update::update_check,
            update::update_install
        ])
        .run(tauri::generate_context!())
        .expect("no se pudo iniciar STREAMLINE");
}
