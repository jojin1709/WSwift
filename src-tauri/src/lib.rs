pub mod commands;
pub mod models;
pub mod services;

use services::runner::ProcessRunner;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .manage(ProcessRunner::new())
        .invoke_handler(tauri::generate_handler![
            commands::app_info,
            commands::process::start_run,
            commands::process::cancel_run,
            commands::doctor::run_all_checks,
            commands::doctor::run_single_check,
            commands::wsl::convert_to_wsl_path,
        ])
        .run(tauri::generate_context!())
        .expect("error while running WSwift");
}
