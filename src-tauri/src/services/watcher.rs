// SPDX-License-Identifier: AGPL-3.0-only
//! Debounced file system watcher for the active registered project root.

use std::collections::HashMap;
use std::path::{Component, Path, PathBuf};
use std::sync::{mpsc, Mutex};
use std::thread;
use std::time::{Duration, Instant};

use notify::{Event, EventKind, RecommendedWatcher, RecursiveMode, Watcher};
use tauri::{AppHandle, Emitter};

use crate::models::{AppError, ProjectFileEvent};

pub const EVENT_PROJECT_FILE_CHANGED: &str = "project:file-changed";

const DEBOUNCE_WINDOW: Duration = Duration::from_millis(300);
const IGNORED_DIRS: &[&str] = &[".build", ".git", "node_modules"];

/// Returns true if any component of `path` is an ignored build/VCS directory.
pub fn should_ignore_path(path: &Path) -> bool {
    path.components().any(|comp| {
        if let Component::Normal(name) = comp {
            let lower = name.to_string_lossy().to_ascii_lowercase();
            IGNORED_DIRS.contains(&lower.as_str())
        } else {
            false
        }
    })
}

fn event_kind_label(kind: EventKind) -> &'static str {
    match kind {
        EventKind::Create(_) => "created",
        EventKind::Modify(_) => "modified",
        EventKind::Remove(_) => "removed",
        _ => "changed",
    }
}

struct ActiveWatcher {
    stop_tx: mpsc::Sender<()>,
    _watcher: RecommendedWatcher,
}

#[derive(Default)]
pub struct ProjectWatcher {
    active: Mutex<Option<ActiveWatcher>>,
}

impl ProjectWatcher {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn stop(&self) {
        if let Ok(mut guard) = self.active.lock() {
            if let Some(watcher) = guard.take() {
                let _ = watcher.stop_tx.send(());
            }
        }
    }

    pub fn watch(
        &self,
        app: AppHandle,
        project_id: String,
        root_in: PathBuf,
    ) -> Result<(), AppError> {
        self.stop();
        let root = crate::services::paths::clean_path(&root_in);

        let (event_tx, event_rx) = mpsc::channel::<notify::Result<Event>>();
        let (stop_tx, stop_rx) = mpsc::channel::<()>();

        let mut watcher = notify::recommended_watcher(move |res| {
            let _ = event_tx.send(res);
        })
        .map_err(|err| {
            AppError::new("WATCH_FAILED", "Could not start file watcher.").with_raw(err.to_string())
        })?;

        watcher
            .watch(&root, RecursiveMode::Recursive)
            .map_err(|err| {
                AppError::new(
                    "WATCH_FAILED",
                    "Could not watch the selected project folder.",
                )
                .with_raw(err.to_string())
            })?;

        thread::spawn(move || {
            let mut pending: HashMap<PathBuf, (&'static str, Instant)> = HashMap::new();

            loop {
                if stop_rx.try_recv().is_ok() {
                    break;
                }

                match event_rx.recv_timeout(Duration::from_millis(80)) {
                    Ok(Ok(event)) => {
                        if matches!(
                            event.kind,
                            EventKind::Create(_) | EventKind::Modify(_) | EventKind::Remove(_)
                        ) {
                            let label = event_kind_label(event.kind);
                            let at = Instant::now();
                            for path in event.paths {
                                let cleaned = crate::services::paths::clean_path(&path);
                                if !should_ignore_path(&cleaned) {
                                    pending.insert(cleaned, (label, at));
                                }
                            }
                        }
                    }
                    Ok(Err(_)) | Err(mpsc::RecvTimeoutError::Timeout) => {}
                    Err(mpsc::RecvTimeoutError::Disconnected) => break,
                }

                let now = Instant::now();
                let ready: Vec<(PathBuf, &'static str)> = pending
                    .iter()
                    .filter(|(_, (_, seen_at))| now.duration_since(*seen_at) >= DEBOUNCE_WINDOW)
                    .map(|(path, (label, _))| (path.clone(), *label))
                    .collect();

                for (path, label) in ready {
                    pending.remove(&path);
                    let display = path
                        .strip_prefix(&root)
                        .unwrap_or(&path)
                        .to_string_lossy()
                        .to_string();
                    let _ = app.emit(
                        EVENT_PROJECT_FILE_CHANGED,
                        ProjectFileEvent {
                            project_id: project_id.clone(),
                            path: display,
                            kind: label.to_string(),
                        },
                    );
                }
            }
        });

        if let Ok(mut guard) = self.active.lock() {
            *guard = Some(ActiveWatcher {
                stop_tx,
                _watcher: watcher,
            });
        }

        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::should_ignore_path;
    use std::path::Path;

    #[test]
    fn ignores_build_git_and_node_modules() {
        assert!(should_ignore_path(Path::new(r"C:\proj\.build\debug\app")));
        assert!(should_ignore_path(Path::new(r"C:\proj\.git\HEAD")));
        assert!(should_ignore_path(Path::new(
            r"C:\proj\node_modules\pkg\index.js"
        )));
        assert!(!should_ignore_path(Path::new(
            r"C:\proj\Sources\ContentView.swift"
        )));
    }
}
