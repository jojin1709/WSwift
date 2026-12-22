//! Local SQLite persistence service (projects, runs, settings).
//!
//! Secrets (GitHub tokens, Apple ID credentials) are NEVER stored here.

use std::path::Path;
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

use rusqlite::{params, Connection, OptionalExtension};

use crate::models::{AppError, Project, ProjectKind};

pub const SETTING_WSL_DISTRO: &str = "wsl_target_distro";
pub const SETTING_WSL_USER: &str = "wsl_target_user";
pub const SETTING_ACTIVE_PROJECT: &str = "active_project_id";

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

        Ok(())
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
