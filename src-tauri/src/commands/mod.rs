pub mod doctor;
pub mod github;
pub mod process;
pub mod project;
pub mod wsl;

use crate::models::{AppError, AppInfo, TranslatedError};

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
