pub mod commands;
pub mod models;
pub mod services;

use std::path::PathBuf;

use tauri::Manager;

use commands::wsl::WslState;
use services::db::{Database, SETTING_ACTIVE_PROJECT, SETTING_WSL_DISTRO, SETTING_WSL_USER};
use services::runner::ProcessRunner;
use services::watcher::ProjectWatcher;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .manage(ProcessRunner::new())
        .manage(WslState::default())
        .manage(ProjectWatcher::new())
        .setup(|app| {
            let app_data_dir = app
                .path()
                .app_data_dir()
                .unwrap_or_else(|_| PathBuf::from("."));
            let db_path = app_data_dir.join("wswift.db");
            let db = Database::open(&db_path).expect("failed to initialize WSwift database");

            // Restore persisted WSL target distro and Linux user.
            if let Ok(Some(distro)) = db.get_setting(SETTING_WSL_DISTRO) {
                if !distro.trim().is_empty() {
                    app.state::<WslState>().set_target(Some(distro));
                }
            }
            if let Ok(Some(user)) = db.get_setting(SETTING_WSL_USER) {
                if !user.trim().is_empty() {
                    app.state::<WslState>().set_user(Some(user));
                }
            }

            // Resume file watcher for the last active registered project if it still exists.
            if let Ok(Some(active_id)) = db.get_setting(SETTING_ACTIVE_PROJECT) {
                if !active_id.trim().is_empty() {
                    if let Ok(Some(project)) = db.get_project(&active_id) {
                        if let Ok(canonical) =
                            services::paths::canonical_clean(std::path::Path::new(&project.path))
                        {
                            let _ = app.state::<ProjectWatcher>().watch(
                                app.handle().clone(),
                                project.id,
                                canonical,
                            );
                        }
                    }
                }
            }

            app.manage(db);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::app_info,
            commands::translate_error,
            commands::get_app_settings,
            commands::set_app_setting,
            commands::process::start_run,
            commands::process::cancel_run,
            commands::process::record_run_start,
            commands::process::finish_run_history,
            commands::process::list_run_history,
            commands::doctor::run_all_checks,
            commands::doctor::run_single_check,
            commands::wsl::convert_to_wsl_path,
            commands::wsl::get_target_wsl_distro,
            commands::wsl::set_target_wsl_distro,
            commands::wsl::get_target_wsl_user,
            commands::wsl::set_target_wsl_user,
            commands::wsl::create_wsl_user,
            commands::wsl::list_usbipd_devices,
            commands::wsl::attach_usbipd_device,
            commands::project::list_projects,
            commands::project::get_active_project_id,
            commands::project::add_project,
            commands::project::remove_project,
            commands::project::set_active_project,
            commands::project::create_project,
            commands::project::open_in_vscode,
            commands::project::open_project_folder,
            commands::project::list_project_files,
            commands::project::read_project_file,
            commands::project::write_project_file,
            commands::github::save_github_token,
            commands::github::get_github_auth_status,
            commands::github::delete_github_token,
            commands::github::link_project_repo,
            commands::github::create_github_repo,
            commands::github::inject_workflow_and_push,
            commands::github::dispatch_cloud_build,
            commands::github::cancel_cloud_build,
            commands::github::poll_cloud_run,
            commands::github::download_cloud_artifact,
        ])
        .run(tauri::generate_context!())
        .expect("error while running WSwift");
}
