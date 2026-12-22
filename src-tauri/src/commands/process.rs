use tauri::{AppHandle, State};

use crate::models::{AppError, StartRunRequest, StartRunResponse};
use crate::services::runner::ProcessRunner;

#[tauri::command]
pub async fn start_run(
    app: AppHandle,
    runner: State<'_, ProcessRunner>,
    request: StartRunRequest,
) -> Result<StartRunResponse, AppError> {
    runner.start_run(app, request).await
}

#[tauri::command]
pub async fn cancel_run(runner: State<'_, ProcessRunner>, run_id: String) -> Result<(), AppError> {
    runner.cancel_run(&run_id).await
}
