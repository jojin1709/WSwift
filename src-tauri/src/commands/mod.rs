// SPDX-License-Identifier: AGPL-3.0-only
pub mod doctor;
pub mod github;
pub mod process;
pub mod project;
pub mod wsl;

use tauri::{AppHandle, Manager, State};

use crate::models::{AppError, AppInfo, AppSettings, TranslatedError};
use crate::services::db::{
    Database, DEFAULT_EDITOR_FONT_SIZE, DEFAULT_PARENT_DIR, SETTING_DEFAULT_PARENT_DIR,
    SETTING_EDITOR_FONT_SIZE, SETTING_EDITOR_WORD_WRAP, SETTING_GITHUB_OAUTH_CLIENT_ID,
    SETTING_NOTIFY_BUILD_FINISHED, SETTING_REDUCE_MOTION, SETTING_SETUP_BANNER_DISMISSED,
    SETTING_WIZARD_COMPLETED, SETTING_WSL_DISTRO, SETTING_WSL_USER,
};

/// Settings keys the Settings page is allowed to write, with validation.
/// Returns the normalized value to persist.
pub fn validate_setting(key: &str, value: &str) -> Result<String, AppError> {
    let trimmed = value.trim();
    match key {
        SETTING_DEFAULT_PARENT_DIR => {
            if trimmed.is_empty() {
                return Err(AppError::new(
                    "INVALID_SETTING",
                    "Choose a default parent folder first.",
                ));
            }
            Ok(crate::services::paths::clean_path_str(trimmed))
        }
        SETTING_EDITOR_FONT_SIZE => {
            let parsed: i64 = trimmed.parse().map_err(|_| {
                AppError::new("INVALID_SETTING", "Editor font size must be a number.")
            })?;
            if !(10..=24).contains(&parsed) {
                return Err(AppError::new(
                    "INVALID_SETTING",
                    "Editor font size must be between 10 and 24.",
                ));
            }
            Ok(parsed.to_string())
        }
        SETTING_GITHUB_OAUTH_CLIENT_ID => {
            if trimmed.is_empty()
                || trimmed.len() > 100
                || !trimmed
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_' || b == b'.')
            {
                return Err(AppError::new(
                    "INVALID_SETTING",
                    "GitHub OAuth client ID may only contain letters, digits, - _ and .",
                ));
            }
            Ok(trimmed.to_string())
        }
        SETTING_EDITOR_WORD_WRAP
        | SETTING_REDUCE_MOTION
        | SETTING_WIZARD_COMPLETED
        | SETTING_SETUP_BANNER_DISMISSED
        | SETTING_NOTIFY_BUILD_FINISHED => match trimmed.to_ascii_lowercase().as_str() {
            "true" => Ok("true".to_string()),
            "false" => Ok("false".to_string()),
            _ => Err(AppError::new(
                "INVALID_SETTING",
                "This setting must be true or false.",
            )),
        },
        _ => Err(AppError::new(
            "UNKNOWN_SETTING",
            format!("Unknown setting '{key}'."),
        )),
    }
}

fn parse_bool_setting(value: Option<&str>) -> bool {
    value
        .map(|v| v.trim().eq_ignore_ascii_case("true"))
        .unwrap_or(false)
}

/// Reads the full settings aggregate (SQLite settings table + defaults).
#[tauri::command]
pub fn get_app_settings(db: State<'_, Database>) -> Result<AppSettings, AppError> {
    app_settings_from_db(&db)
}

/// Pure DB-backed settings read (unit-testable without Tauri state).
pub fn app_settings_from_db(db: &Database) -> Result<AppSettings, AppError> {
    let get = |key: &str| db.get_setting(key).ok().flatten();
    let editor_font_size = get(SETTING_EDITOR_FONT_SIZE)
        .and_then(|v| v.trim().parse::<i64>().ok())
        .filter(|n| (10..=24).contains(n))
        .unwrap_or(DEFAULT_EDITOR_FONT_SIZE);
    Ok(AppSettings {
        wsl_distro: get(SETTING_WSL_DISTRO).filter(|s| !s.trim().is_empty()),
        wsl_user: get(SETTING_WSL_USER).filter(|s| !s.trim().is_empty()),
        default_parent_dir: get(SETTING_DEFAULT_PARENT_DIR)
            .filter(|s| !s.trim().is_empty())
            .unwrap_or_else(|| DEFAULT_PARENT_DIR.to_string()),
        editor_font_size,
        editor_word_wrap: parse_bool_setting(get(SETTING_EDITOR_WORD_WRAP).as_deref()),
        reduce_motion: parse_bool_setting(get(SETTING_REDUCE_MOTION).as_deref()),
        wizard_completed: parse_bool_setting(get(SETTING_WIZARD_COMPLETED).as_deref()),
        setup_banner_dismissed: parse_bool_setting(get(SETTING_SETUP_BANNER_DISMISSED).as_deref()),
        github_oauth_client_id: get(SETTING_GITHUB_OAUTH_CLIENT_ID)
            .filter(|s| !s.trim().is_empty()),
        // Default on: only an explicit "false" turns notifications off.
        notify_build_finished: get(SETTING_NOTIFY_BUILD_FINISHED)
            .map(|v| !v.trim().eq_ignore_ascii_case("false"))
            .unwrap_or(true),
    })
}

/// Validates and persists one setting.
#[tauri::command]
pub fn set_app_setting(
    db: State<'_, Database>,
    key: String,
    value: String,
) -> Result<(), AppError> {
    let normalized = validate_setting(&key, &value)?;
    db.set_setting(&key, &normalized)
}

/// Creates the app logs folder (`<app-data>/logs`, where `panic.log`
/// lives) and opens it in File Explorer.
#[tauri::command]
pub fn open_logs_folder(app: AppHandle) -> Result<(), AppError> {
    let logs_dir = app
        .path()
        .app_data_dir()
        .map(|dir| dir.join("logs"))
        .unwrap_or_else(|_| std::path::PathBuf::from("logs"));
    std::fs::create_dir_all(&logs_dir).map_err(|err| {
        AppError::new("WRITE_FAILED", "Could not create the logs folder.").with_raw(err.to_string())
    })?;
    let clean = crate::services::paths::clean_path(&logs_dir);
    #[cfg(windows)]
    {
        std::process::Command::new("explorer")
            .arg(&clean)
            .spawn()
            .map_err(|err| {
                AppError::new("OPEN_FOLDER_FAILED", "Could not open the logs folder.")
                    .with_raw(err.to_string())
            })?;
    }
    #[cfg(not(windows))]
    {
        let _ = clean;
    }
    Ok(())
}

/// Translates any error into plain English for the "Fix it" panel.
/// Pure and infallible from the UI's perspective, but kept as a command so
/// frontend code only ever talks to Rust through typed wrappers.
#[tauri::command]
pub fn translate_error(err: AppError) -> Result<TranslatedError, AppError> {
    Ok(crate::services::errors::translate_error(&err))
}

#[tauri::command]
pub fn app_info() -> Result<AppInfo, AppError> {
    Ok(AppInfo {
        name: "WSwift".to_string(),
        version: env!("CARGO_PKG_VERSION").to_string(),
        author: "JOJIN JOHN".to_string(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_font_size_setting() {
        assert_eq!(
            validate_setting(SETTING_EDITOR_FONT_SIZE, "14").unwrap(),
            "14"
        );
        assert_eq!(
            validate_setting(SETTING_EDITOR_FONT_SIZE, " 10 ").unwrap(),
            "10"
        );
        assert!(validate_setting(SETTING_EDITOR_FONT_SIZE, "9").is_err());
        assert!(validate_setting(SETTING_EDITOR_FONT_SIZE, "25").is_err());
        assert!(validate_setting(SETTING_EDITOR_FONT_SIZE, "big").is_err());
    }

    #[test]
    fn validates_boolean_settings() {
        assert_eq!(
            validate_setting(SETTING_REDUCE_MOTION, "TRUE").unwrap(),
            "true"
        );
        assert_eq!(
            validate_setting(SETTING_EDITOR_WORD_WRAP, "false").unwrap(),
            "false"
        );
        assert!(validate_setting(SETTING_REDUCE_MOTION, "yes").is_err());
        assert!(validate_setting(SETTING_WIZARD_COMPLETED, "1").is_err());
    }

    #[test]
    fn validates_parent_dir_and_rejects_unknown_keys() {
        assert_eq!(
            validate_setting(SETTING_DEFAULT_PARENT_DIR, r"C:\wswift-projects").unwrap(),
            r"C:\wswift-projects"
        );
        assert!(validate_setting(SETTING_DEFAULT_PARENT_DIR, "  ").is_err());
        assert!(validate_setting("not_a_setting", "x").is_err());
        assert!(validate_setting(SETTING_WSL_USER, "jojin").is_err());
    }

    #[test]
    fn fresh_database_yields_first_run_defaults() {
        // Phase 6d step 5: a brand-new wswift.db must give the banner its
        // "never completed / never dismissed" starting point, the default
        // projects parent, and sane editor defaults.
        let db = Database::open_in_memory().unwrap();
        let settings = app_settings_from_db(&db).unwrap();
        assert_eq!(settings.wsl_distro, None);
        assert_eq!(settings.wsl_user, None);
        assert_eq!(settings.default_parent_dir, r"C:\wswift-projects");
        assert_eq!(settings.editor_font_size, DEFAULT_EDITOR_FONT_SIZE);
        assert!(!settings.editor_word_wrap);
        assert!(!settings.reduce_motion);
        assert!(!settings.wizard_completed);
        assert!(!settings.setup_banner_dismissed);
        assert!(db.list_projects().unwrap().is_empty());
    }

    #[test]
    fn fresh_file_database_opens_with_first_run_defaults_and_persists() {
        // End-to-end version of the fresh-install check against a real
        // wswift.db file in a temp app-data dir (Phase 6d step 5).
        let dir = std::env::temp_dir().join(format!("wswift_firstrun_{}", uuid::Uuid::new_v4()));
        let db_path = dir.join("wswift.db");
        {
            let db = Database::open(&db_path).unwrap();
            let settings = app_settings_from_db(&db).unwrap();
            assert_eq!(settings.default_parent_dir, r"C:\wswift-projects");
            assert!(!settings.wizard_completed);
            assert!(!settings.setup_banner_dismissed);
            db.set_setting(SETTING_WIZARD_COMPLETED, "true").unwrap();
        }
        // Reopen: defaults were materialized by migration and the
        // completed flag persists across restarts.
        let db = Database::open(&db_path).unwrap();
        let reopened = app_settings_from_db(&db).unwrap();
        assert!(reopened.wizard_completed);
        assert_eq!(reopened.default_parent_dir, r"C:\wswift-projects");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn settings_persist_round_trip_in_sqlite() {
        let db = Database::open_in_memory().unwrap();
        db.set_setting(SETTING_EDITOR_FONT_SIZE, "16").unwrap();
        db.set_setting(SETTING_REDUCE_MOTION, "true").unwrap();
        assert_eq!(
            db.get_setting(SETTING_EDITOR_FONT_SIZE).unwrap().as_deref(),
            Some("16")
        );
        assert_eq!(
            db.get_setting(SETTING_REDUCE_MOTION).unwrap().as_deref(),
            Some("true")
        );
        // Overwrite updates in place.
        db.set_setting(SETTING_EDITOR_FONT_SIZE, "12").unwrap();
        assert_eq!(
            db.get_setting(SETTING_EDITOR_FONT_SIZE).unwrap().as_deref(),
            Some("12")
        );
    }
}
