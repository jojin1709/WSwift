pub mod commands;
pub mod models;
pub mod services;

use commands::wsl::WslState;
use services::runner::ProcessRunner;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .manage(ProcessRunner::new())
        .manage(WslState::default())
        .invoke_handler(tauri::generate_handler![
            commands::app_info,
            commands::process::start_run,
            commands::process::cancel_run,
            commands::doctor::run_all_checks,
            commands::doctor::run_single_check,
            commands::wsl::convert_to_wsl_path,
            commands::wsl::get_target_wsl_distro,
        ])
        .run(tauri::generate_context!())
        .expect("error while running WSwift");
}
