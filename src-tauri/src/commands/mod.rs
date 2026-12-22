pub mod doctor;
pub mod github;
pub mod process;
pub mod project;
pub mod wsl;

use crate::models::{AppError, AppInfo};

#[tauri::command]
pub fn app_info() -> Result<AppInfo, AppError> {
    Ok(AppInfo {
        name: "WSwift".to_string(),
        version: env!("CARGO_PKG_VERSION").to_string(),
        author: "JOJIN JOHN".to_string(),
    })
}
