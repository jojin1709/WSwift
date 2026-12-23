// SPDX-License-Identifier: AGPL-3.0-only
pub mod commands;
pub mod models;
pub mod services;

use std::io::Write;
use std::path::{Path, PathBuf};

use tauri::Manager;

use commands::wsl::WslState;
use services::db::{Database, SETTING_ACTIVE_PROJECT, SETTING_WSL_DISTRO, SETTING_WSL_USER};
use services::runner::ProcessRunner;
use services::watcher::ProjectWatcher;

const APP_IDENTIFIER: &str = "com.jojin.wswift";

/// Default app-data directory without a Tauri `AppHandle` (for the panic
/// hook, which must be installed before the builder exists).
fn default_app_data_dir() -> PathBuf {
    if let Ok(appdata) = std::env::var("APPDATA") {
        if !appdata.is_empty() {
            return PathBuf::from(appdata).join(APP_IDENTIFIER);
        }
    }
    if let Ok(home) = std::env::var("HOME") {
        if !home.is_empty() {
            #[cfg(target_os = "macos")]
            return PathBuf::from(home)
                .join("Library/Application Support")
                .join(APP_IDENTIFIER);
            #[cfg(not(target_os = "macos"))]
            return PathBuf::from(home)
                .join(".local/share")
                .join(APP_IDENTIFIER);
        }
    }
    PathBuf::from(".")
}

/// Redacts secret-looking material from a panic message: the GitHub token
/// when available from the keyring, plus verbatim path prefixes.
pub fn redact_panic_text(text: &str, token: Option<&str>) -> String {
    crate::commands::github::redact_secrets(text, token, None).replace(r"\\?\", "")
}

/// Formats one panic record for `logs/panic.log`.
pub fn format_panic_record(
    message: &str,
    location: Option<(&str, u32, u32)>,
    unix_secs: i64,
) -> String {
    let loc = location
        .map(|(file, line, col)| format!(" ({file}:{line}:{col})"))
        .unwrap_or_default();
    format!("--- panic at unix:{unix_secs}{loc} ---\n{message}\n")
}

fn write_panic_log(dir: &Path, record: &str) -> std::io::Result<()> {
    let logs_dir = dir.join("logs");
    std::fs::create_dir_all(&logs_dir)?;
    let mut file = std::fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(logs_dir.join("panic.log"))?;
    file.write_all(record.as_bytes())
}

/// Installs a panic hook that appends a redacted record to
/// `<app-data>/logs/panic.log`, then chains to the previous hook.
fn install_panic_hook() {
    let previous = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        let payload = if let Some(s) = info.payload().downcast_ref::<&str>() {
            s.to_string()
        } else if let Some(s) = info.payload().downcast_ref::<String>() {
            s.clone()
        } else {
            "Box<dyn Any>".to_string()
        };
        let token = keyring::Entry::new("wswift", "github-token")
            .ok()
            .and_then(|entry| entry.get_password().ok());
        let redacted = redact_panic_text(&payload, token.as_deref());
        let location = info
            .location()
            .map(|loc| (loc.file(), loc.line(), loc.column()));
        let record = format_panic_record(&redacted, location, crate::services::db::now_unix_secs());
        let _ = write_panic_log(&default_app_data_dir(), &record);
        previous(info);
    }));
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    install_panic_hook();
    tauri::Builder::default()
        // Single instance: a second launch focuses the existing window
        // instead of opening a duplicate (which would fight over SQLite).
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.set_focus();
            }
        }))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        // In-app updates: signed updater artifacts published by the
        // release workflow (see docs/CODE_SIGNING.md for signing).
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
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
            commands::open_logs_folder,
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
            commands::project::move_project,
            commands::project::remove_project,
            commands::project::set_active_project,
            commands::project::create_project,
            commands::project::open_in_vscode,
            commands::project::open_project_folder,
            commands::project::list_project_files,
            commands::project::read_project_file,
            commands::project::save_editor_draft,
            commands::project::load_editor_draft,
            commands::project::clear_editor_draft,
            commands::project::write_project_file,
            commands::project::create_project_file,
            commands::project::rename_project_file,
            commands::project::delete_project_file,
            commands::github::save_github_token,
            commands::github::start_github_device_flow,
            commands::github::list_signing_secrets,
            commands::github::upload_signing_secrets,
            commands::github::poll_github_device_flow,
            commands::github::get_github_auth_status,
            commands::github::delete_github_token,
            commands::github::link_project_repo,
            commands::github::create_github_repo,
            commands::github::inject_workflow_and_push,
            commands::github::inject_preview_workflow_and_push,
            commands::github::dispatch_preview_build,
            commands::github::poll_preview_run,
            commands::github::download_preview_artifact,
            commands::github::list_preview_history,
            commands::github::read_preview_asset,
            commands::github::dispatch_cloud_build,
            commands::github::cancel_cloud_build,
            commands::github::poll_cloud_run,
            commands::github::download_cloud_artifact,
        ])
        .run(tauri::generate_context!())
        .expect("error while running WSwift");
}

#[cfg(test)]
mod capability_tests {
    #[test]
    fn single_instance_plugin_is_registered() {
        let cargo_toml = include_str!("../Cargo.toml");
        assert!(
            cargo_toml.contains("tauri-plugin-single-instance"),
            "single-instance plugin dependency missing"
        );
        let lib_rs = include_str!("lib.rs");
        assert!(
            lib_rs.contains("tauri_plugin_single_instance::init"),
            "single-instance plugin must be registered (first) in the builder"
        );
        // Registered before dialog so a duplicate launch exits early.
        let single_at = lib_rs.find("tauri_plugin_single_instance::init").unwrap();
        let dialog_at = lib_rs.find("tauri_plugin_dialog::init").unwrap();
        assert!(single_at < dialog_at);
    }

    #[test]
    fn panic_text_is_redacted_and_formatted() {
        let token = "ghp_supersecret";
        let redacted = crate::redact_panic_text(&format!("boom token={token}"), Some(token));
        assert!(!redacted.contains(token), "token leaked: {redacted}");
        assert!(redacted.contains("***"));

        let record = crate::format_panic_record(
            "index out of bounds",
            Some(("src/services/db.rs", 42, 7)),
            1_700_000_000,
        );
        assert!(record.contains("unix:1700000000"), "{record}");
        assert!(record.contains("db.rs:42:7"), "{record}");
        assert!(record.contains("index out of bounds"), "{record}");
    }

    #[test]
    fn write_panic_log_appends_under_logs_dir() {
        let dir = std::env::temp_dir().join(format!("wswift_panic_log_{}", uuid::Uuid::new_v4()));
        crate::write_panic_log(&dir, "first\n").unwrap();
        crate::write_panic_log(&dir, "second\n").unwrap();
        let content = std::fs::read_to_string(dir.join("logs/panic.log")).unwrap();
        assert_eq!(content, "first\nsecond\n");
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// Release versioning (Phase 6d step 1): package.json, Cargo.toml and
    /// tauri.conf.json must all carry the same version, matching the
    /// `CARGO_PKG_VERSION` that Settings → About displays via `get_app_info`.
    #[test]
    fn version_is_consistent_across_manifests() {
        let pkg: serde_json::Value =
            serde_json::from_str(include_str!("../../package.json")).unwrap();
        let tauri_conf: serde_json::Value =
            serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
        let cargo_toml = include_str!("../Cargo.toml");

        let pkg_version = pkg["version"].as_str().expect("package.json version");
        let tauri_version = tauri_conf["version"].as_str().expect("tauri.conf version");
        assert_eq!(
            pkg_version, tauri_version,
            "package.json/tauri.conf version drift"
        );
        assert_eq!(
            pkg_version,
            env!("CARGO_PKG_VERSION"),
            "Cargo.toml version drift (Settings About shows CARGO_PKG_VERSION)"
        );
        assert!(
            cargo_toml.contains(&format!("version = \"{pkg_version}\"")),
            "Cargo.toml must declare version = \"{pkg_version}\""
        );
    }

    /// The opener capability must enumerate exact hosts only — no `https://*`
    /// or other wildcard URL scopes (security review H2).
    #[test]
    fn opener_scope_is_exact_hosts_only() {
        let raw = include_str!("../capabilities/default.json");
        let parsed: serde_json::Value = serde_json::from_str(raw).unwrap();
        let permissions = parsed["permissions"].as_array().unwrap();

        let mut allowed_urls: Vec<String> = Vec::new();
        for permission in permissions {
            let text = permission.to_string();
            if let Some(identifier) = permission.get("identifier").and_then(|v| v.as_str()) {
                if identifier == "opener:allow-open-url" {
                    for entry in permission["allow"].as_array().unwrap() {
                        allowed_urls.push(
                            entry["url"]
                                .as_str()
                                .expect("url scope must be a string")
                                .to_string(),
                        );
                    }
                }
            }
            // No wildcard capability strings anywhere except URL path suffixes.
            assert!(
                !text.contains("\"https://*\""),
                "wildcard https scope must not exist: {text}"
            );
        }

        assert!(!allowed_urls.is_empty(), "opener scope must not be empty");
        let expected_hosts = [
            "github.com",
            "api.github.com",
            "developer.apple.com",
            "xcodereleases.com",
            "swift.org",
            "download.swift.org",
            "visualstudio.microsoft.com",
            "linkedin.com",
        ];
        for host in expected_hosts {
            assert!(
                allowed_urls
                    .iter()
                    .any(|u| u == &format!("https://{host}/*")
                        || u == &format!("https://www.{host}/*")),
                "opener allowlist must include exact host {host}: {allowed_urls:?}"
            );
        }
        for url in &allowed_urls {
            let Some(rest) = url.strip_prefix("https://") else {
                panic!("opener scope must be https: {url}");
            };
            let host = rest.split('/').next().unwrap_or("");
            assert!(!host.contains('*'), "wildcard host not allowed: {url}");
            assert_eq!(
                rest,
                format!("{host}/*"),
                "scope must be exact host + path wildcard: {url}"
            );
        }
    }
}
