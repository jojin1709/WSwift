// SPDX-License-Identifier: AGPL-3.0-only
//! Local SQLite persistence service (projects, runs, settings).
//!
//! Secrets (GitHub tokens, Apple ID credentials) are NEVER stored here.

use std::path::Path;
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

use rusqlite::{params, Connection, OptionalExtension};

use crate::models::{AppError, Project, ProjectKind, RunHistoryEntry};

pub const SETTING_WSL_DISTRO: &str = "wsl_target_distro";
pub const SETTING_WSL_USER: &str = "wsl_target_user";
pub const SETTING_ACTIVE_PROJECT: &str = "active_project_id";
pub const SETTING_DEFAULT_PARENT_DIR: &str = "default_parent_dir";
pub const SETTING_EDITOR_FONT_SIZE: &str = "editor_font_size";
pub const SETTING_EDITOR_WORD_WRAP: &str = "editor_word_wrap";
pub const SETTING_REDUCE_MOTION: &str = "reduce_motion";
pub const SETTING_WIZARD_COMPLETED: &str = "wizard_completed";
pub const SETTING_SETUP_BANNER_DISMISSED: &str = "setup_banner_dismissed";
pub const SETTING_NOTIFY_BUILD_FINISHED: &str = "notify_build_finished";
/// OAuth App client ID (public) used for GitHub device-flow login.
pub const SETTING_GITHUB_OAUTH_CLIENT_ID: &str = "github_oauth_client_id";

pub const DEFAULT_PARENT_DIR: &str = r"C:\wswift-projects";
pub const DEFAULT_EDITOR_FONT_SIZE: i64 = 13;

pub fn now_unix_secs() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

pub struct Database {
    conn: Mutex<Connection>,
}

impl Database {
    pub fn open(path: &Path) -> Result<Self, AppError> {
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent).map_err(|err| {
                AppError::new("DB_INIT_FAILED", "Could not create app data folder.")
                    .with_raw(err.to_string())
            })?;
        }
        let conn = Connection::open(path).map_err(|err| {
            AppError::new("DB_INIT_FAILED", "Could not open local WSwift database.")
                .with_raw(err.to_string())
        })?;
        let db = Self {
            conn: Mutex::new(conn),
        };
        db.migrate()?;
        Ok(db)
    }

    #[cfg(test)]
    pub fn open_in_memory() -> Result<Self, AppError> {
        let conn = Connection::open_in_memory().map_err(|err| {
            AppError::new("DB_INIT_FAILED", "Could not open in-memory database.")
                .with_raw(err.to_string())
        })?;
        let db = Self {
            conn: Mutex::new(conn),
        };
        db.migrate()?;
        Ok(db)
    }

    pub fn migrate(&self) -> Result<(), AppError> {
        let conn = self
            .conn
            .lock()
            .map_err(|_| AppError::new("DB_LOCK", "Database lock was poisoned."))?;

        conn.execute_batch(
            "
            CREATE TABLE IF NOT EXISTS projects (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                path TEXT NOT NULL UNIQUE,
                kind TEXT NOT NULL,
                created_at INTEGER NOT NULL,
                last_opened_at INTEGER NOT NULL,
                github_repo TEXT,
                last_cloud_run_id INTEGER,
                last_cloud_status TEXT,
                last_cloud_minutes INTEGER
            );

            CREATE TABLE IF NOT EXISTS runs (
                id TEXT PRIMARY KEY,
                project_id TEXT,
                kind TEXT NOT NULL,
                status TEXT NOT NULL,
                exit_code INTEGER,
                started_at INTEGER NOT NULL,
                ended_at INTEGER
            );

            CREATE TABLE IF NOT EXISTS settings (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL
            );
            ",
        )
        .map_err(|err| {
            AppError::new("DB_MIGRATE_FAILED", "Could not migrate local database.")
                .with_raw(err.to_string())
        })?;

        // Safe additive migrations for existing Phase 3 databases.
        let new_cols = [
            "ALTER TABLE projects ADD COLUMN github_repo TEXT",
            "ALTER TABLE projects ADD COLUMN last_cloud_run_id INTEGER",
            "ALTER TABLE projects ADD COLUMN last_cloud_status TEXT",
            "ALTER TABLE projects ADD COLUMN last_cloud_minutes INTEGER",
        ];
        for sql in new_cols {
            let _ = conn.execute(sql, []);
        }
        // Run-history columns: human label + external URL (e.g. GitHub run).
        for sql in [
            "ALTER TABLE runs ADD COLUMN label TEXT NOT NULL DEFAULT ''",
            "ALTER TABLE runs ADD COLUMN url TEXT",
            "ALTER TABLE runs ADD COLUMN log_text TEXT",
        ] {
            let _ = conn.execute(sql, []);
        }

        // Migrate existing rows: strip the Windows \\?\ verbatim prefix
        // (added by std::fs::canonicalize) from stored project paths so
        // git/code/explorer/child processes never receive it.
        let existing: Vec<(String, String)> = {
            let mut stmt = conn
                .prepare("SELECT id, path FROM projects")
                .map_err(|err| {
                    AppError::new("DB_MIGRATE_FAILED", "Could not read project paths.")
                        .with_raw(err.to_string())
                })?;
            let rows = stmt
                .query_map([], |row| {
                    Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
                })
                .map_err(|err| {
                    AppError::new("DB_MIGRATE_FAILED", "Could not read project paths.")
                        .with_raw(err.to_string())
                })?;
            let mut rows_vec = Vec::new();
            for row in rows {
                rows_vec.push(row.map_err(|err| {
                    AppError::new("DB_MIGRATE_FAILED", "Could not read project path row.")
                        .with_raw(err.to_string())
                })?);
            }
            rows_vec
        };
        for (id, path) in existing {
            let cleaned = crate::services::paths::clean_path_str(&path);
            if cleaned != path {
                // If the cleaned path already exists as a separate row
                // (UNIQUE(path) conflict), drop this verbatim duplicate.
                if conn
                    .execute(
                        "UPDATE projects SET path = ?2 WHERE id = ?1",
                        params![id, cleaned],
                    )
                    .is_err()
                {
                    let _ = conn.execute("DELETE FROM projects WHERE id = ?1", params![id]);
                }
            }
        }

        // Prune run history on startup: older than 30 days, or beyond the
        // newest 200 runs (their log_text goes with the row).
        let _ = prune_run_history_conn(&conn, now_unix_secs());

        Ok(())
    }

    /// Stores (redacted, already capped by the caller) log text for a run
    /// without touching its status — used by the process runner when a
    /// streamed run exits, before the frontend records the final status.
    pub fn set_run_log_text(&self, id: &str, log_text: &str) -> Result<(), AppError> {
        let conn = self
            .conn
            .lock()
            .map_err(|_| AppError::new("DB_LOCK", "Database lock was poisoned."))?;
        conn.execute(
            "UPDATE runs SET log_text = ?2 WHERE id = ?1",
            params![id, log_text],
        )
        .map_err(|err| {
            AppError::new("DB_WRITE_FAILED", "Could not save run log.").with_raw(err.to_string())
        })?;
        Ok(())
    }

    /// Deletes runs older than 30 days and all but the newest 200 runs.
    /// Returns the number of rows deleted.
    pub fn prune_run_history(&self) -> Result<usize, AppError> {
        let conn = self
            .conn
            .lock()
            .map_err(|_| AppError::new("DB_LOCK", "Database lock was poisoned."))?;
        prune_run_history_conn(&conn, now_unix_secs())
    }

    pub fn get_setting(&self, key: &str) -> Result<Option<String>, AppError> {
        let conn = self
            .conn
            .lock()
            .map_err(|_| AppError::new("DB_LOCK", "Database lock was poisoned."))?;
        conn.query_row(
            "SELECT value FROM settings WHERE key = ?1",
            params![key],
            |row| row.get(0),
        )
        .optional()
        .map_err(|err| {
            AppError::new("DB_READ_FAILED", "Could not read app setting.").with_raw(err.to_string())
        })
    }

    pub fn set_setting(&self, key: &str, value: &str) -> Result<(), AppError> {
        let conn = self
            .conn
            .lock()
            .map_err(|_| AppError::new("DB_LOCK", "Database lock was poisoned."))?;
        conn.execute(
            "INSERT INTO settings (key, value) VALUES (?1, ?2)
             ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            params![key, value],
        )
        .map_err(|err| {
            AppError::new("DB_WRITE_FAILED", "Could not save app setting.")
                .with_raw(err.to_string())
        })?;
        Ok(())
    }

    pub fn list_projects(&self) -> Result<Vec<Project>, AppError> {
        let conn = self
            .conn
            .lock()
            .map_err(|_| AppError::new("DB_LOCK", "Database lock was poisoned."))?;
        let mut stmt = conn
            .prepare(
                "SELECT id, name, path, kind, created_at, last_opened_at,
                        github_repo, last_cloud_run_id, last_cloud_status, last_cloud_minutes
                 FROM projects
                 ORDER BY last_opened_at DESC",
            )
            .map_err(|err| {
                AppError::new("DB_READ_FAILED", "Could not list projects.")
                    .with_raw(err.to_string())
            })?;

        let rows = stmt.query_map([], map_project_row).map_err(|err| {
            AppError::new("DB_READ_FAILED", "Could not query projects.").with_raw(err.to_string())
        })?;

        let mut projects = Vec::new();
        for row in rows {
            projects.push(row.map_err(|err| {
                AppError::new("DB_READ_FAILED", "Could not read project row.")
                    .with_raw(err.to_string())
            })?);
        }
        Ok(projects)
    }

    pub fn get_project(&self, id: &str) -> Result<Option<Project>, AppError> {
        let conn = self
            .conn
            .lock()
            .map_err(|_| AppError::new("DB_LOCK", "Database lock was poisoned."))?;
        conn.query_row(
            "SELECT id, name, path, kind, created_at, last_opened_at,
                    github_repo, last_cloud_run_id, last_cloud_status, last_cloud_minutes
             FROM projects WHERE id = ?1",
            params![id],
            map_project_row,
        )
        .optional()
        .map_err(|err| {
            AppError::new("DB_READ_FAILED", "Could not read project.").with_raw(err.to_string())
        })
    }

    pub fn insert_project(&self, project: &Project) -> Result<(), AppError> {
        let conn = self
            .conn
            .lock()
            .map_err(|_| AppError::new("DB_LOCK", "Database lock was poisoned."))?;
        conn.execute(
            "INSERT INTO projects (
                id, name, path, kind, created_at, last_opened_at,
                github_repo, last_cloud_run_id, last_cloud_status, last_cloud_minutes
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)
             ON CONFLICT(path) DO UPDATE SET
                 name = excluded.name,
                 kind = excluded.kind,
                 last_opened_at = excluded.last_opened_at",
            params![
                project.id,
                project.name,
                crate::services::paths::clean_path_str(&project.path),
                project.kind.as_str(),
                project.created_at,
                project.last_opened_at,
                project.github_repo,
                project.last_cloud_run_id,
                project.last_cloud_status,
                project.last_cloud_minutes,
            ],
        )
        .map_err(|err| {
            AppError::new("DB_WRITE_FAILED", "Could not save project.").with_raw(err.to_string())
        })?;
        Ok(())
    }

    pub fn set_project_github_repo(&self, id: &str, repo: &str) -> Result<(), AppError> {
        let conn = self
            .conn
            .lock()
            .map_err(|_| AppError::new("DB_LOCK", "Database lock was poisoned."))?;
        conn.execute(
            "UPDATE projects SET github_repo = ?2 WHERE id = ?1",
            params![id, repo],
        )
        .map_err(|err| {
            AppError::new("DB_WRITE_FAILED", "Could not link GitHub repo.")
                .with_raw(err.to_string())
        })?;
        Ok(())
    }

    pub fn update_project_cloud_run(
        &self,
        id: &str,
        run_id: i64,
        status: &str,
        minutes: i64,
    ) -> Result<(), AppError> {
        let conn = self
            .conn
            .lock()
            .map_err(|_| AppError::new("DB_LOCK", "Database lock was poisoned."))?;
        conn.execute(
            "UPDATE projects
             SET last_cloud_run_id = ?2, last_cloud_status = ?3, last_cloud_minutes = ?4
             WHERE id = ?1",
            params![id, run_id, status, minutes],
        )
        .map_err(|err| {
            AppError::new("DB_WRITE_FAILED", "Could not update cloud run status.")
                .with_raw(err.to_string())
        })?;
        Ok(())
    }

    /// Re-points a project at a new folder (used by the OneDrive "Move
    /// project" helper). Fails on the UNIQUE(path) constraint if another
    /// project already uses that folder.
    pub fn update_project_path(&self, id: &str, path: &str) -> Result<(), AppError> {
        let conn = self
            .conn
            .lock()
            .map_err(|_| AppError::new("DB_LOCK", "Database lock was poisoned."))?;
        conn.execute(
            "UPDATE projects SET path = ?2 WHERE id = ?1",
            params![id, crate::services::paths::clean_path_str(path)],
        )
        .map_err(|err| {
            let message = if err.to_string().contains("UNIQUE") {
                "Another project already uses that folder."
            } else {
                "Could not update the project folder."
            };
            AppError::new("DB_WRITE_FAILED", message).with_raw(err.to_string())
        })?;
        Ok(())
    }

    pub fn touch_project(&self, id: &str, timestamp: i64) -> Result<(), AppError> {
        let conn = self
            .conn
            .lock()
            .map_err(|_| AppError::new("DB_LOCK", "Database lock was poisoned."))?;
        conn.execute(
            "UPDATE projects SET last_opened_at = ?2 WHERE id = ?1",
            params![id, timestamp],
        )
        .map_err(|err| {
            AppError::new("DB_WRITE_FAILED", "Could not update project timestamp.")
                .with_raw(err.to_string())
        })?;
        Ok(())
    }

    /// Records the start of a run (status `running`). Idempotent per id so
    /// a retried record call updates the label/project instead of failing.
    pub fn insert_run(
        &self,
        id: &str,
        project_id: Option<&str>,
        kind: &str,
        label: &str,
        started_at: i64,
    ) -> Result<(), AppError> {
        let conn = self
            .conn
            .lock()
            .map_err(|_| AppError::new("DB_LOCK", "Database lock was poisoned."))?;
        conn.execute(
            "INSERT INTO runs (id, project_id, kind, label, status, started_at)
             VALUES (?1, ?2, ?3, ?4, 'running', ?5)
             ON CONFLICT(id) DO UPDATE SET
                 project_id = excluded.project_id,
                 kind = excluded.kind,
                 label = excluded.label",
            params![id, project_id, kind, label, started_at],
        )
        .map_err(|err| {
            AppError::new("DB_WRITE_FAILED", "Could not save run history.")
                .with_raw(err.to_string())
        })?;
        Ok(())
    }

    /// Marks a run finished with its final status/exit code (and optional
    /// external URL). If the start was never recorded, a finished row is
    /// inserted so the attempt is not lost from history.
    pub fn finish_run(
        &self,
        id: &str,
        status: &str,
        exit_code: Option<i32>,
        ended_at: i64,
        url: Option<&str>,
        log_text: Option<&str>,
    ) -> Result<(), AppError> {
        let conn = self
            .conn
            .lock()
            .map_err(|_| AppError::new("DB_LOCK", "Database lock was poisoned."))?;
        let updated = conn
            .execute(
                "UPDATE runs
                 SET status = ?2, exit_code = ?3, ended_at = ?4,
                     url = COALESCE(?5, url),
                     log_text = COALESCE(?6, log_text)
                 WHERE id = ?1",
                params![id, status, exit_code, ended_at, url, log_text],
            )
            .map_err(|err| {
                AppError::new("DB_WRITE_FAILED", "Could not finish run history.")
                    .with_raw(err.to_string())
            })?;
        if updated == 0 {
            conn.execute(
                "INSERT INTO runs (id, project_id, kind, label, status, exit_code, started_at, ended_at, url, log_text)
                 VALUES (?1, NULL, 'run', '', ?2, ?3, ?4, ?4, ?5, ?6)",
                params![id, status, exit_code, ended_at, url, log_text],
            )
            .map_err(|err| {
                AppError::new("DB_WRITE_FAILED", "Could not finish run history.")
                    .with_raw(err.to_string())
            })?;
        }
        Ok(())
    }

    /// Lists run history newest-first, optionally filtered by kind,
    /// status, and/or project. Bounded scan (local app scale).
    pub fn list_runs(
        &self,
        kind: Option<&str>,
        status: Option<&str>,
        project_id: Option<&str>,
        limit: i64,
    ) -> Result<Vec<RunHistoryEntry>, AppError> {
        let conn = self
            .conn
            .lock()
            .map_err(|_| AppError::new("DB_LOCK", "Database lock was poisoned."))?;
        let mut stmt = conn
            .prepare(
                "SELECT id, project_id, kind, label, status, exit_code, started_at, ended_at, url, log_text
                 FROM runs
                 ORDER BY started_at DESC, id DESC
                 LIMIT 1000",
            )
            .map_err(|err| {
                AppError::new("DB_READ_FAILED", "Could not list run history.")
                    .with_raw(err.to_string())
            })?;
        let rows = stmt
            .query_map([], |row| {
                let started_at: i64 = row.get(6)?;
                let ended_at: Option<i64> = row.get(7)?;
                Ok(RunHistoryEntry {
                    id: row.get(0)?,
                    project_id: row.get(1)?,
                    kind: row.get(2)?,
                    label: row.get::<_, String>(3).unwrap_or_default(),
                    status: row.get(4)?,
                    exit_code: row.get(5)?,
                    started_at,
                    ended_at,
                    duration_secs: ended_at.map(|end| end.saturating_sub(started_at)),
                    url: row.get(8)?,
                    log_text: row.get(9)?,
                })
            })
            .map_err(|err| {
                AppError::new("DB_READ_FAILED", "Could not query run history.")
                    .with_raw(err.to_string())
            })?;
        let mut entries = Vec::new();
        for row in rows {
            let entry = row.map_err(|err| {
                AppError::new("DB_READ_FAILED", "Could not read run history row.")
                    .with_raw(err.to_string())
            })?;
            if let Some(kind) = kind {
                if entry.kind != kind {
                    continue;
                }
            }
            if let Some(status) = status {
                if entry.status != status {
                    continue;
                }
            }
            if let Some(project_id) = project_id {
                if entry.project_id.as_deref() != Some(project_id) {
                    continue;
                }
            }
            entries.push(entry);
            if entries.len() >= limit.max(0) as usize {
                break;
            }
        }
        Ok(entries)
    }

    pub fn remove_project(&self, id: &str) -> Result<(), AppError> {
        let conn = self
            .conn
            .lock()
            .map_err(|_| AppError::new("DB_LOCK", "Database lock was poisoned."))?;
        conn.execute("DELETE FROM projects WHERE id = ?1", params![id])
            .map_err(|err| {
                AppError::new("DB_WRITE_FAILED", "Could not remove project.")
                    .with_raw(err.to_string())
            })?;
        Ok(())
    }
}

/// Pruning rules for run history (logs included): keep at most the newest
/// [`MAX_RUN_HISTORY_ROWS`] runs and nothing older than 30 days.
pub const MAX_RUN_HISTORY_ROWS: usize = 200;
pub const RUN_HISTORY_MAX_AGE_SECS: i64 = 30 * 24 * 60 * 60;

fn prune_run_history_conn(conn: &Connection, now_secs: i64) -> Result<usize, AppError> {
    let cutoff = now_secs.saturating_sub(RUN_HISTORY_MAX_AGE_SECS);
    let by_age = conn
        .execute("DELETE FROM runs WHERE started_at < ?1", params![cutoff])
        .map_err(|err| {
            AppError::new("DB_WRITE_FAILED", "Could not prune old run history.")
                .with_raw(err.to_string())
        })?;
    let by_count = conn
        .execute(
            "DELETE FROM runs WHERE id NOT IN (
                SELECT id FROM runs ORDER BY started_at DESC, id DESC LIMIT ?1
             )",
            params![MAX_RUN_HISTORY_ROWS as i64],
        )
        .map_err(|err| {
            AppError::new("DB_WRITE_FAILED", "Could not prune run history.")
                .with_raw(err.to_string())
        })?;
    Ok(by_age + by_count)
}

fn map_project_row(row: &rusqlite::Row<'_>) -> rusqlite::Result<Project> {
    let kind_str: String = row.get(3)?;
    Ok(Project {
        id: row.get(0)?,
        name: row.get(1)?,
        // Defense in depth: never hand a verbatim-prefixed path to the UI
        // or a child process, even if a legacy row slipped past migrate().
        path: crate::services::paths::clean_path_str(&row.get::<_, String>(2)?),
        kind: ProjectKind::from_db(&kind_str),
        created_at: row.get(4)?,
        last_opened_at: row.get(5)?,
        github_repo: row.get(6)?,
        last_cloud_run_id: row.get(7)?,
        last_cloud_status: row.get(8)?,
        last_cloud_minutes: row.get(9)?,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn migrates_and_persists_settings_and_projects() {
        let db = Database::open_in_memory().unwrap();

        assert_eq!(db.get_setting(SETTING_WSL_DISTRO).unwrap(), None);
        db.set_setting(SETTING_WSL_DISTRO, "Ubuntu-24.04").unwrap();
        db.set_setting(SETTING_WSL_USER, "jojoubu").unwrap();
        assert_eq!(
            db.get_setting(SETTING_WSL_DISTRO).unwrap().as_deref(),
            Some("Ubuntu-24.04")
        );
        assert_eq!(
            db.get_setting(SETTING_WSL_USER).unwrap().as_deref(),
            Some("jojoubu")
        );

        let proj = Project {
            id: "p1".into(),
            name: "HelloSwift".into(),
            path: r"C:\Projects\HelloSwift".into(),
            kind: ProjectKind::IosXtool,
            created_at: 100,
            last_opened_at: 100,
            github_repo: None,
            last_cloud_run_id: None,
            last_cloud_status: None,
            last_cloud_minutes: None,
        };
        db.insert_project(&proj).unwrap();

        db.set_project_github_repo("p1", "jojin1709/HelloSwift")
            .unwrap();
        db.update_project_cloud_run("p1", 42, "success", 30)
            .unwrap();

        let loaded = db.get_project("p1").unwrap().unwrap();
        assert_eq!(loaded.github_repo.as_deref(), Some("jojin1709/HelloSwift"));
        assert_eq!(loaded.last_cloud_run_id, Some(42));
        assert_eq!(loaded.last_cloud_status.as_deref(), Some("success"));
        assert_eq!(loaded.last_cloud_minutes, Some(30));

        db.remove_project("p1").unwrap();
        assert!(db.list_projects().unwrap().is_empty());
    }

    #[test]
    fn update_project_path_moves_the_record_and_keeps_uniqueness() {
        let db = Database::open_in_memory().unwrap();
        let mk = |id: &str, path: &str| Project {
            id: id.into(),
            name: id.into(),
            path: path.into(),
            kind: ProjectKind::SwiftPackage,
            created_at: 1,
            last_opened_at: 1,
            github_repo: None,
            last_cloud_run_id: None,
            last_cloud_status: None,
            last_cloud_minutes: None,
        };
        db.insert_project(&mk("p1", r"C:\old\OneDrive\Proj"))
            .unwrap();
        db.insert_project(&mk("p2", r"C:\wswift-projects\Other"))
            .unwrap();

        db.update_project_path("p1", r"C:\wswift-projects\Proj")
            .unwrap();
        assert_eq!(
            db.get_project("p1").unwrap().unwrap().path,
            r"C:\wswift-projects\Proj"
        );

        // UNIQUE(path) conflict -> friendly message, nothing changed.
        let err = db
            .update_project_path("p1", r"C:\wswift-projects\Other")
            .unwrap_err();
        assert!(err.message.contains("already uses"), "{}", err.message);
        assert_eq!(
            db.get_project("p1").unwrap().unwrap().path,
            r"C:\wswift-projects\Proj"
        );
    }

    #[test]
    fn run_history_records_finishes_and_filters() {
        let db = Database::open_in_memory().unwrap();

        db.insert_run("r-cloud-1", Some("p1"), "cloud", "Cloud Mac build", 1_000)
            .unwrap();
        db.insert_run(
            "r-wiz-1",
            None,
            "wizard",
            "swiftly install 6.4 (Ubuntu)",
            2_000,
        )
        .unwrap();
        db.insert_run("r-run-1", Some("p1"), "run", "ping 127.0.0.1", 3_000)
            .unwrap();

        // Still running: no duration yet.
        let running = db.list_runs(None, Some("running"), None, 10).unwrap();
        assert_eq!(running.len(), 3);
        assert!(running.iter().all(|r| r.duration_secs.is_none()));

        db.finish_run(
            "r-cloud-1",
            "success",
            Some(0),
            1_600,
            Some("https://github.com/o/r/actions/runs/42"),
            Some("Cloud Mac build summary\nArtifact: build/app.ipa"),
        )
        .unwrap();
        db.finish_run("r-wiz-1", "failed", Some(1), 2_300, None, None)
            .unwrap();

        // Newest first + duration derived from ended-started.
        let all = db.list_runs(None, None, None, 10).unwrap();
        assert_eq!(all[0].id, "r-run-1");
        let cloud = all.iter().find(|r| r.id == "r-cloud-1").unwrap();
        assert_eq!(cloud.status, "success");
        assert_eq!(cloud.duration_secs, Some(600));
        assert_eq!(
            cloud.url.as_deref(),
            Some("https://github.com/o/r/actions/runs/42")
        );
        assert_eq!(cloud.label, "Cloud Mac build");
        assert_eq!(
            cloud.log_text.as_deref(),
            Some("Cloud Mac build summary\nArtifact: build/app.ipa")
        );

        // Filters by kind / status / project.
        assert_eq!(
            db.list_runs(Some("cloud"), None, None, 10).unwrap().len(),
            1
        );
        let failed = db.list_runs(None, Some("failed"), None, 10).unwrap();
        assert_eq!(failed.len(), 1);
        assert_eq!(failed[0].exit_code, Some(1));
        assert_eq!(failed[0].duration_secs, Some(300));
        assert_eq!(db.list_runs(None, None, Some("p1"), 10).unwrap().len(), 2);
        assert!(db
            .list_runs(Some("cloud"), Some("failed"), None, 10)
            .unwrap()
            .is_empty());

        // Limit is honored.
        assert_eq!(db.list_runs(None, None, None, 2).unwrap().len(), 2);
    }

    #[test]
    fn set_run_log_text_and_prune_old_or_excess_runs() {
        let db = Database::open_in_memory().unwrap();
        let now = 100 * RUN_HISTORY_MAX_AGE_SECS;

        // One run that will be too old, plus 205 recent runs.
        db.insert_run(
            "old",
            None,
            "run",
            "old run",
            now - RUN_HISTORY_MAX_AGE_SECS - 1,
        )
        .unwrap();
        for i in 0..205 {
            db.insert_run(
                &format!("r{i:03}"),
                None,
                "run",
                &format!("run {i}"),
                now - 1000 + i,
            )
            .unwrap();
        }
        db.set_run_log_text("r204", "line one\nline two").unwrap();
        let kept = db
            .list_runs(None, None, None, 500)
            .unwrap()
            .into_iter()
            .find(|r| r.id == "r204")
            .unwrap();
        assert_eq!(kept.log_text.as_deref(), Some("line one\nline two"));

        let deleted = prune_run_history_conn(&db.conn.lock().unwrap(), now).unwrap();
        // 1 too-old + 5 beyond the newest 200.
        assert_eq!(deleted, 6);
        let remaining = db.list_runs(None, None, None, 500).unwrap();
        assert_eq!(remaining.len(), 200);
        assert!(remaining.iter().all(|r| r.id != "old"));
        assert!(remaining.iter().any(|r| r.id == "r204"));
        // The newest survivor kept its stored log.
        assert_eq!(
            remaining
                .iter()
                .find(|r| r.id == "r204")
                .unwrap()
                .log_text
                .as_deref(),
            Some("line one\nline two")
        );
    }

    #[test]
    fn finish_run_without_start_still_records_history() {
        let db = Database::open_in_memory().unwrap();
        db.finish_run(
            "orphan",
            "failed",
            Some(128),
            5_000,
            None,
            Some("git failed"),
        )
        .unwrap();
        let entries = db.list_runs(None, None, None, 10).unwrap();
        assert_eq!(entries.len(), 1);
        assert_eq!(entries[0].id, "orphan");
        assert_eq!(entries[0].status, "failed");
    }

    #[cfg(windows)]
    #[test]
    fn insert_strips_verbatim_prefix_before_storing() {
        let db = Database::open_in_memory().unwrap();
        let proj = Project {
            id: "p-verbatim".into(),
            name: "HelloSwift".into(),
            path: r"\\?\C:\Projects\HelloSwift".into(),
            kind: ProjectKind::IosXtool,
            created_at: 100,
            last_opened_at: 100,
            github_repo: None,
            last_cloud_run_id: None,
            last_cloud_status: None,
            last_cloud_minutes: None,
        };
        db.insert_project(&proj).unwrap();
        assert_eq!(
            db.get_project("p-verbatim").unwrap().unwrap().path,
            r"C:\Projects\HelloSwift"
        );
    }

    #[cfg(windows)]
    #[test]
    fn migrate_strips_verbatim_prefix_from_existing_rows() {
        let db = Database::open_in_memory().unwrap();
        {
            // Simulate a legacy row written before paths were cleaned.
            let conn = db.conn.lock().unwrap();
            conn.execute(
                "INSERT INTO projects (id, name, path, kind, created_at, last_opened_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
                params![
                    "legacy",
                    "Legacy",
                    r"\\?\C:\Projects\Legacy",
                    "ios-xtool",
                    1,
                    1
                ],
            )
            .unwrap();
        }
        db.migrate().unwrap();
        assert_eq!(
            db.get_project("legacy").unwrap().unwrap().path,
            r"C:\Projects\Legacy"
        );
    }
}
