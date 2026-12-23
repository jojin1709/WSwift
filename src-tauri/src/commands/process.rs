// SPDX-License-Identifier: AGPL-3.0-only
use tauri::{AppHandle, State};

use crate::models::{
    AppError, FinishRunRequest, RecordRunRequest, RunHistoryEntry, StartRunRequest,
    StartRunResponse,
};
use crate::services::db::{now_unix_secs, Database};
use crate::services::runner::ProcessRunner;

use super::wsl::WslState;

#[tauri::command]
pub async fn start_run(
    app: AppHandle,
    runner: State<'_, ProcessRunner>,
    db: State<'_, Database>,
    wsl_state: State<'_, WslState>,
    request: StartRunRequest,
) -> Result<StartRunResponse, AppError> {
    runner.start_run(app, &db, &wsl_state, request).await
}

#[tauri::command]
pub async fn cancel_run(runner: State<'_, ProcessRunner>, run_id: String) -> Result<(), AppError> {
    runner.cancel_run(&run_id).await
}

/// Persists the start of a run (kind: `cloud`, `wizard`, or `run`) so the
/// Build page history survives restarts.
#[tauri::command]
pub fn record_run_start(
    db: State<'_, Database>,
    request: RecordRunRequest,
) -> Result<(), AppError> {
    let kind = if request.kind.trim().is_empty() {
        "run"
    } else {
        request.kind.trim()
    };
    db.insert_run(
        &request.id,
        request.project_id.as_deref(),
        kind,
        &request.label,
        now_unix_secs(),
    )
}

/// Marks a recorded run finished with its final status and duration source.
#[tauri::command]
pub fn finish_run_history(
    db: State<'_, Database>,
    request: FinishRunRequest,
) -> Result<(), AppError> {
    db.finish_run(
        &request.id,
        &request.status,
        request.exit_code,
        now_unix_secs(),
        request.url.as_deref(),
        request.log_text.as_deref(),
    )?;
    // Keep history (and its stored logs) bounded: 30 days / 200 runs.
    let _ = db.prune_run_history();
    Ok(())
}

/// Lists persisted run history (newest first), with optional kind/status/project filters.
#[tauri::command]
pub fn list_run_history(
    db: State<'_, Database>,
    kind: Option<String>,
    status: Option<String>,
    project_id: Option<String>,
) -> Result<Vec<RunHistoryEntry>, AppError> {
    db.list_runs(
        kind.as_deref().filter(|s| !s.is_empty()),
        status.as_deref().filter(|s| !s.is_empty()),
        project_id.as_deref().filter(|s| !s.is_empty()),
        200,
    )
}
