use std::process::Stdio;
use std::sync::Arc;
use std::time::Duration;

use dashmap::DashMap;
use tauri::{AppHandle, Emitter};
use tokio::io::{AsyncBufReadExt, BufReader};
use tokio::process::Command;
use tokio::sync::mpsc;
use tokio::time::MissedTickBehavior;
use uuid::Uuid;

use crate::models::{
    AppError, RunExitEvent, RunLogEvent, StartRunRequest, StartRunResponse, StreamKind,
};

/// Windows creation flag to avoid flashing a console window.
#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

/// Maximum number of lines to buffer per stream before flushing an event.
const BATCH_MAX_LINES: usize = 50;

/// Maximum time to wait before flushing buffered lines.
const BATCH_FLUSH_INTERVAL: Duration = Duration::from_millis(50);

/// Executables explicitly permitted to be spawned from the frontend.
/// `ping` is included for Phase 1 streaming diagnostics; `vswhere`, `usbipd`, and `winget` for Phase 2 checks/helpers.
const ALLOWED_EXECUTABLES: &[&str] = &[
    "swift", "wsl", "xtool", "git", "code", "ping", "vswhere", "usbipd", "winget",
];

/// Event names emitted to the frontend.
pub const EVENT_RUN_LOG: &str = "run:log";
pub const EVENT_RUN_EXIT: &str = "run:exit";

#[derive(Debug, Clone)]
struct ActiveRun {
    pid: Option<u32>,
}

#[derive(Debug)]
struct StreamLine {
    stream: StreamKind,
    line: String,
}

#[derive(Clone, Default)]
pub struct ProcessRunner {
    active_runs: Arc<DashMap<String, ActiveRun>>,
}

impl ProcessRunner {
    pub fn new() -> Self {
        Self {
            active_runs: Arc::new(DashMap::new()),
        }
    }

    pub fn validate_program(program: &str) -> Result<String, AppError> {
        let trimmed = program.trim();
        if trimmed.is_empty() {
            return Err(AppError::new(
                "EMPTY_PROGRAM",
                "No command was provided to run.",
            ));
        }

        // Normalize bare executable name (reject paths so callers cannot bypass allowlist).
        if trimmed.contains('/') || trimmed.contains('\\') {
            return Err(AppError::new(
                "DISALLOWED_PROGRAM",
                format!("Executable path '{trimmed}' is not allowed."),
            )
            .with_steps(vec![
                "Use a bare allowlisted command name (swift, wsl, xtool, git, code, ping, vswhere, usbipd, winget).".into(),
            ]));
        }

        let normalized = trimmed.to_ascii_lowercase();
        let without_exe = normalized.strip_suffix(".exe").unwrap_or(&normalized);

        if !ALLOWED_EXECUTABLES.contains(&without_exe) {
            return Err(AppError::new(
                "DISALLOWED_PROGRAM",
                format!("Command '{trimmed}' is not on the WSwift allowlist."),
            )
            .with_steps(vec![
                "Only swift, wsl, xtool, git, code, ping, vswhere, usbipd, and winget can be run directly."
                    .into(),
            ]));
        }

        Ok(without_exe.to_string())
    }

    pub async fn start_run(
        &self,
        app: AppHandle,
        request: StartRunRequest,
    ) -> Result<StartRunResponse, AppError> {
        let program = Self::validate_program(&request.program)?;
        let run_id = Uuid::new_v4().to_string();
        let label = request.label.unwrap_or_else(|| {
            if request.args.is_empty() {
                program.clone()
            } else {
                format!("{} {}", program, request.args.join(" "))
            }
        });

        let mut cmd = Command::new(&program);
        cmd.args(&request.args)
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .stdin(Stdio::null())
            .kill_on_drop(true);

        if let Some(cwd) = request.cwd.as_deref() {
            let trimmed = cwd.trim();
            if !trimmed.is_empty() {
                let path = std::fs::canonicalize(trimmed).map_err(|err| {
                    AppError::new(
                        "INVALID_CWD",
                        "The working folder for this command could not be found.",
                    )
                    .with_raw(err.to_string())
                })?;
                cmd.current_dir(path);
            }
        }

        #[cfg(windows)]
        cmd.creation_flags(CREATE_NO_WINDOW);

        let mut child = cmd.spawn().map_err(|err| {
            AppError::new(
                "SPAWN_FAILED",
                format!("Could not start '{program}'. Make sure it is installed and on PATH."),
            )
            .with_raw(err.to_string())
        })?;

        let pid = child.id();
        self.active_runs.insert(run_id.clone(), ActiveRun { pid });

        let stdout = child.stdout.take();
        let stderr = child.stderr.take();

        let (tx, rx) = mpsc::channel::<StreamLine>(256);

        let stdout_task = stdout.map(|out| {
            let tx = tx.clone();
            tokio::spawn(async move {
                let mut reader = BufReader::new(out).lines();
                while let Ok(Some(line)) = reader.next_line().await {
                    if tx
                        .send(StreamLine {
                            stream: StreamKind::Stdout,
                            line,
                        })
                        .await
                        .is_err()
                    {
                        break;
                    }
                }
            })
        });

        let stderr_task = stderr.map(|err_stream| {
            let tx = tx.clone();
            tokio::spawn(async move {
                let mut reader = BufReader::new(err_stream).lines();
                while let Ok(Some(line)) = reader.next_line().await {
                    if tx
                        .send(StreamLine {
                            stream: StreamKind::Stderr,
                            line,
                        })
                        .await
                        .is_err()
                    {
                        break;
                    }
                }
            })
        });

        drop(tx);

        let batcher_app = app.clone();
        let batcher_run_id = run_id.clone();
        let batcher_task = tokio::spawn(run_batcher(batcher_app, batcher_run_id, rx));

        let active_runs = Arc::clone(&self.active_runs);
        let waiter_run_id = run_id.clone();
        tokio::spawn(async move {
            let status = child.wait().await;

            if let Some(task) = stdout_task {
                let _ = task.await;
            }
            if let Some(task) = stderr_task {
                let _ = task.await;
            }
            let _ = batcher_task.await;

            active_runs.remove(&waiter_run_id);

            let code = status.ok().and_then(|exit| exit.code());
            let _ = app.emit(
                EVENT_RUN_EXIT,
                RunExitEvent {
                    run_id: waiter_run_id,
                    code,
                },
            );
        });

        Ok(StartRunResponse { run_id, label })
    }

    pub async fn cancel_run(&self, run_id: &str) -> Result<(), AppError> {
        let Some((_, active)) = self.active_runs.remove(run_id) else {
            return Ok(());
        };

        if let Some(pid) = active.pid {
            kill_process_tree(pid).await?;
        }

        Ok(())
    }
}

async fn run_batcher(app: AppHandle, run_id: String, mut rx: mpsc::Receiver<StreamLine>) {
    let mut stdout_buf: Vec<String> = Vec::with_capacity(BATCH_MAX_LINES);
    let mut stderr_buf: Vec<String> = Vec::with_capacity(BATCH_MAX_LINES);

    let mut interval = tokio::time::interval(BATCH_FLUSH_INTERVAL);
    interval.set_missed_tick_behavior(MissedTickBehavior::Skip);

    loop {
        tokio::select! {
            maybe_line = rx.recv() => {
                match maybe_line {
                    Some(StreamLine { stream: StreamKind::Stdout, line }) => {
                        stdout_buf.push(line);
                        if stdout_buf.len() >= BATCH_MAX_LINES {
                            flush_buffer(&app, &run_id, StreamKind::Stdout, &mut stdout_buf);
                        }
                    }
                    Some(StreamLine { stream: StreamKind::Stderr, line }) => {
                        stderr_buf.push(line);
                        if stderr_buf.len() >= BATCH_MAX_LINES {
                            flush_buffer(&app, &run_id, StreamKind::Stderr, &mut stderr_buf);
                        }
                    }
                    None => {
                        flush_buffer(&app, &run_id, StreamKind::Stdout, &mut stdout_buf);
                        flush_buffer(&app, &run_id, StreamKind::Stderr, &mut stderr_buf);
                        break;
                    }
                }
            }
            _ = interval.tick() => {
                flush_buffer(&app, &run_id, StreamKind::Stdout, &mut stdout_buf);
                flush_buffer(&app, &run_id, StreamKind::Stderr, &mut stderr_buf);
            }
        }
    }
}

fn flush_buffer(app: &AppHandle, run_id: &str, stream: StreamKind, buf: &mut Vec<String>) {
    if buf.is_empty() {
        return;
    }

    let lines = std::mem::take(buf);
    let _ = app.emit(
        EVENT_RUN_LOG,
        RunLogEvent {
            run_id: run_id.to_string(),
            stream,
            lines,
        },
    );
}

#[cfg(windows)]
async fn kill_process_tree(pid: u32) -> Result<(), AppError> {
    let mut cmd = Command::new("taskkill");
    cmd.args(["/T", "/F", "/PID", &pid.to_string()])
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .stdin(Stdio::null())
        .creation_flags(CREATE_NO_WINDOW);

    let _ = cmd.status().await.map_err(|err| {
        AppError::new("CANCEL_FAILED", "Could not stop the running process.")
            .with_raw(err.to_string())
    })?;

    Ok(())
}

#[cfg(not(windows))]
async fn kill_process_tree(pid: u32) -> Result<(), AppError> {
    let _ = Command::new("kill")
        .args(["-TERM", &pid.to_string()])
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status()
        .await;

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::ProcessRunner;

    #[test]
    fn allows_listed_executables() {
        assert_eq!(ProcessRunner::validate_program("ping").unwrap(), "ping");
        assert_eq!(
            ProcessRunner::validate_program("SWIFT.EXE").unwrap(),
            "swift"
        );
        assert_eq!(ProcessRunner::validate_program("wsl").unwrap(), "wsl");
        assert_eq!(ProcessRunner::validate_program("xtool").unwrap(), "xtool");
        assert_eq!(ProcessRunner::validate_program("git").unwrap(), "git");
        assert_eq!(ProcessRunner::validate_program("code").unwrap(), "code");
        assert_eq!(
            ProcessRunner::validate_program("vswhere").unwrap(),
            "vswhere"
        );
        assert_eq!(ProcessRunner::validate_program("usbipd").unwrap(), "usbipd");
        assert_eq!(ProcessRunner::validate_program("winget").unwrap(), "winget");
    }

    #[test]
    fn rejects_unlisted_or_path_executables() {
        assert!(ProcessRunner::validate_program("powershell").is_err());
        assert!(ProcessRunner::validate_program("cmd").is_err());
        assert!(ProcessRunner::validate_program("C:\\Windows\\System32\\ping.exe").is_err());
        assert!(ProcessRunner::validate_program("").is_err());
    }
}
