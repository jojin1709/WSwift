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
                last_opened_at INTEGER NOT NULL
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
                "SELECT id, name, path, kind, created_at, last_opened_at
                 FROM projects
                 ORDER BY last_opened_at DESC",
            )
            .map_err(|err| {
                AppError::new("DB_READ_FAILED", "Could not list projects.")
                    .with_raw(err.to_string())
            })?;

        let rows = stmt
            .query_map([], |row| {
                let kind_str: String = row.get(3)?;
                Ok(Project {
                    id: row.get(0)?,
                    name: row.get(1)?,
                    path: row.get(2)?,
                    kind: ProjectKind::from_db(&kind_str),
                    created_at: row.get(4)?,
                    last_opened_at: row.get(5)?,
                })
            })
            .map_err(|err| {
                AppError::new("DB_READ_FAILED", "Could not query projects.")
                    .with_raw(err.to_string())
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
            "SELECT id, name, path, kind, created_at, last_opened_at
             FROM projects WHERE id = ?1",
            params![id],
            |row| {
                let kind_str: String = row.get(3)?;
                Ok(Project {
                    id: row.get(0)?,
                    name: row.get(1)?,
                    path: row.get(2)?,
                    kind: ProjectKind::from_db(&kind_str),
                    created_at: row.get(4)?,
                    last_opened_at: row.get(5)?,
                })
            },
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
            "INSERT INTO projects (id, name, path, kind, created_at, last_opened_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)
             ON CONFLICT(path) DO UPDATE SET
                 name = excluded.name,
                 kind = excluded.kind,
                 last_opened_at = excluded.last_opened_at",
            params![
                project.id,
                project.name,
                project.path,
                project.kind.as_str(),
                project.created_at,
                project.last_opened_at,
            ],
        )
        .map_err(|err| {
            AppError::new("DB_WRITE_FAILED", "Could not save project.").with_raw(err.to_string())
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
        };
        db.insert_project(&proj).unwrap();

        let list = db.list_projects().unwrap();
        assert_eq!(list.len(), 1);
        assert_eq!(list[0].kind, ProjectKind::IosXtool);

        db.touch_project("p1", 200).unwrap();
        assert_eq!(db.get_project("p1").unwrap().unwrap().last_opened_at, 200);

        db.remove_project("p1").unwrap();
        assert!(db.list_projects().unwrap().is_empty());
    }
}
