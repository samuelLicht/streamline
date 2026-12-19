mod commands;

use std::sync::Mutex;
use streamline_core::{Engine, EngineConfig};
use tauri::Manager;

pub struct AppState {
    pub engine: Mutex<Engine>,
    pub data_dir: std::path::PathBuf,
}

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            let data_dir = app.path().app_data_dir()?;
            std::fs::create_dir_all(&data_dir)?;
            let engine = Engine::open(EngineConfig {
                memory_limit_mb: commands::memory_limit_mb(),
                temp_dir: Some(data_dir.join("tmp")),
                ..Default::default()
            })
            .map_err(|e| Box::<dyn std::error::Error>::from(e.to_string()))?;
            app.manage(AppState {
                engine: Mutex::new(engine),
                data_dir,
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::engine_info,
            commands::demo_generate,
            commands::demo_flow,
            commands::flow_sql,
            commands::flow_page,
            commands::table_page,
            commands::save_text_file
        ])
        .run(tauri::generate_context!())
        .expect("no se pudo iniciar STREAMLINE");
}
