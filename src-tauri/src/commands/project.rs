// SPDX-License-Identifier: AGPL-3.0-only
//! Project registration, template scaffolding, path validation, and quick-editor file I/O.

use std::path::{Path, PathBuf};
use std::process::Stdio;

use tauri::{AppHandle, Manager, State};
use tokio::process::Command;
use uuid::Uuid;

use crate::commands::wsl::{convert_windows_path_for_wsl, WslState};
use crate::models::{AppError, CreateProjectRequest, Project, ProjectFileEntry, ProjectKind};
use crate::services::db::{now_unix_secs, Database, SETTING_ACTIVE_PROJECT};
use crate::services::paths::{canonical_clean, clean_path, clean_path_str};
use crate::services::watcher::{should_ignore_path, ProjectWatcher};

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

const WSL_ENV_PREAMBLE: &str =
    "[ -f \"$HOME/.local/share/swiftly/env.sh\" ] && . \"$HOME/.local/share/swiftly/env.sh\"; export PATH=\"$HOME/.local/bin:$PATH\"; ";

/// Validates a Swift project name against `^[A-Za-z][A-Za-z0-9_-]{0,47}$`.
pub fn validate_project_name(name: &str) -> Result<String, AppError> {
    let trimmed = name.trim();
    let bytes = trimmed.as_bytes();
    if bytes.is_empty() || bytes.len() > 48 {
        return Err(AppError::new(
            "INVALID_PROJECT_NAME",
            "Project name must be 1 to 48 characters.",
        ));
    }
    if !bytes[0].is_ascii_alphabetic() {
        return Err(AppError::new(
            "INVALID_PROJECT_NAME",
            "Project name must start with a letter.",
        ));
    }
    if !bytes[1..]
        .iter()
        .all(|b| b.is_ascii_alphanumeric() || *b == b'_' || *b == b'-')
    {
        return Err(AppError::new(
            "INVALID_PROJECT_NAME",
            "Project name may only contain letters, digits, underscores, and hyphens.",
        ));
    }
    Ok(trimmed.to_string())
}

/// Detects project kind from files at the canonicalized project root.
pub fn detect_project_kind(root: &Path) -> Result<ProjectKind, AppError> {
    if !root.join("Package.swift").is_file() {
        return Err(AppError::new(
            "NOT_SWIFTPM",
            "This folder does not contain a Package.swift file.",
        )
        .with_steps(vec![
            "Choose a SwiftPM project folder (WSwift does not use .xcodeproj).".into(),
        ]));
    }

    if root.join("xtool.yml").is_file() {
        Ok(ProjectKind::IosXtool)
    } else {
        Ok(ProjectKind::SwiftPackage)
    }
}

/// Canonicalizes `candidate` and verifies it is strictly inside `project_root`.
pub fn validate_path_inside_project(
    project_root: &Path,
    candidate: &Path,
) -> Result<PathBuf, AppError> {
    let canonical_root = canonical_clean(project_root).map_err(|err| {
        AppError::new("INVALID_PROJECT_ROOT", "Project folder no longer exists.")
            .with_raw(err.to_string())
    })?;
    let canonical_target = canonical_clean(candidate).map_err(|err| {
        AppError::new("FILE_NOT_FOUND", "The requested file could not be found.")
            .with_raw(err.to_string())
    })?;

    if !canonical_target.starts_with(&canonical_root) {
        return Err(AppError::new(
            "PATH_OUTSIDE_PROJECT",
            "Access denied: file path is outside the active project folder.",
        ));
    }

    Ok(canonical_target)
}

fn resolve_registered_project(db: &Database, project_id: &str) -> Result<Project, AppError> {
    db.get_project(project_id)?.ok_or_else(|| {
        AppError::new(
            "PROJECT_NOT_FOUND",
            "That project is no longer registered in WSwift.",
        )
    })
}

/// Maximum walk depth / entry count for `collect_files` (M5/M7 bounds).
const MAX_WALK_DEPTH: usize = 32;
const MAX_WALK_ENTRIES: usize = 10_000;

fn collect_files(root: &Path, dir: &Path, out: &mut Vec<ProjectFileEntry>, depth: usize) {
    if depth > MAX_WALK_DEPTH || out.len() >= MAX_WALK_ENTRIES {
        return;
    }
    let Ok(entries) = std::fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        if out.len() >= MAX_WALK_ENTRIES {
            return;
        }
        let path = entry.path();
        if should_ignore_path(&path) {
            continue;
        }
        // `DirEntry::file_type` does not follow symlinks: symlinked dirs are
        // never recursed into (no outside-tree listing, no symlink cycles)
        // and symlinked files are skipped entirely.
        let Ok(file_type) = entry.file_type() else {
            continue;
        };
        if file_type.is_dir() {
            collect_files(root, &path, out, depth + 1);
        } else if file_type.is_file() {
            let ext = path
                .extension()
                .and_then(|e| e.to_str())
                .map(|s| s.to_ascii_lowercase())
                .unwrap_or_default();
            let name = entry.file_name().to_string_lossy().to_string();
            let is_editable = matches!(
                ext.as_str(),
                "swift" | "yml" | "yaml" | "json" | "md" | "txt" | "toml"
            ) || name == "Package.swift"
                || name == "xtool.yml";
            if is_editable {
                let rel = path
                    .strip_prefix(root)
                    .unwrap_or(&path)
                    .to_string_lossy()
                    .replace('\\', "/");
                out.push(ProjectFileEntry {
                    name,
                    relative_path: rel,
                    path: clean_path_str(&path.to_string_lossy()),
                });
            }
        }
    }
}

// ---------------------------------------------------------------------------
// Tauri commands
// ---------------------------------------------------------------------------

#[tauri::command]
pub fn list_projects(db: State<'_, Database>) -> Result<Vec<Project>, AppError> {
    db.list_projects()
}

#[tauri::command]
pub fn get_active_project_id(db: State<'_, Database>) -> Result<Option<String>, AppError> {
    db.get_setting(SETTING_ACTIVE_PROJECT)
}

#[tauri::command]
pub fn add_project(
    app: AppHandle,
    db: State<'_, Database>,
    watcher: State<'_, ProjectWatcher>,
    path: String,
) -> Result<Project, AppError> {
    let canonical = canonical_clean(Path::new(path.trim())).map_err(|err| {
        AppError::new("INVALID_PATH", "That project folder could not be found.")
            .with_raw(err.to_string())
    })?;
    let kind = detect_project_kind(&canonical)?;
    let name = canonical
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("SwiftProject")
        .to_string();
    let now = now_unix_secs();

    let project = Project {
        id: Uuid::new_v4().to_string(),
        name,
        path: clean_path(&canonical).to_string_lossy().into_owned(),
        kind,
        created_at: now,
        last_opened_at: now,
        github_repo: None,
        last_cloud_run_id: None,
        last_cloud_status: None,
        last_cloud_minutes: None,
    };

    db.insert_project(&project)?;
    db.set_setting(SETTING_ACTIVE_PROJECT, &project.id)?;
    let _ = watcher.watch(app, project.id.clone(), clean_path(&canonical));

    Ok(project)
}

#[tauri::command]
pub fn remove_project(
    db: State<'_, Database>,
    watcher: State<'_, ProjectWatcher>,
    id: String,
) -> Result<(), AppError> {
    if db.get_setting(SETTING_ACTIVE_PROJECT)?.as_deref() == Some(id.as_str()) {
        watcher.stop();
        db.set_setting(SETTING_ACTIVE_PROJECT, "")?;
    }
    db.remove_project(&id)
}

#[tauri::command]
pub fn set_active_project(
    app: AppHandle,
    db: State<'_, Database>,
    watcher: State<'_, ProjectWatcher>,
    id: String,
) -> Result<Project, AppError> {
    let project = resolve_registered_project(&db, &id)?;
    let canonical = canonical_clean(Path::new(&project.path)).map_err(|err| {
        AppError::new("INVALID_PROJECT_ROOT", "Project folder no longer exists.")
            .with_raw(err.to_string())
    })?;
    let now = now_unix_secs();
    db.touch_project(&project.id, now)?;
    db.set_setting(SETTING_ACTIVE_PROJECT, &project.id)?;
    let _ = watcher.watch(app, project.id.clone(), canonical);

    Ok(Project {
        last_opened_at: now,
        ..project
    })
}

#[tauri::command]
pub async fn create_project(
    app: AppHandle,
    db: State<'_, Database>,
    wsl_state: State<'_, WslState>,
    watcher: State<'_, ProjectWatcher>,
    request: CreateProjectRequest,
) -> Result<Project, AppError> {
    let valid_name = validate_project_name(&request.name)?;
    let parent = canonical_clean(Path::new(request.parent_dir.trim())).map_err(|err| {
        AppError::new("INVALID_PATH", "Parent folder could not be found.").with_raw(err.to_string())
    })?;

    let target_dir = parent.join(&valid_name);
    if target_dir.exists() {
        return Err(AppError::new(
            "ALREADY_EXISTS",
            format!("Folder '{valid_name}' already exists in that location."),
        ));
    }

    match request.template {
        ProjectKind::IosXtool => {
            let distro = wsl_state.get_target().ok_or_else(|| {
                AppError::new(
                    "NEEDS_UBUNTU",
                    "Install and configure Ubuntu-24.04 in the Setup Wizard first.",
                )
            })?;
            let wsl_parent =
                convert_windows_path_for_wsl(Some(&distro), &parent.to_string_lossy()).await?;
            let user = wsl_state.get_user();

            let script = format!("{WSL_ENV_PREAMBLE}cd \"$1\" && xtool new \"$2\" --skip-setup");
            let mut args: Vec<&str> = vec!["-d", &distro];
            if let Some(ref u) = user {
                args.push("-u");
                args.push(u.as_str());
            }
            args.extend_from_slice(&["-e", "bash", "-lc", &script, "--", &wsl_parent, &valid_name]);

            let mut cmd = Command::new("wsl");
            cmd.args(&args)
                .stdout(Stdio::piped())
                .stderr(Stdio::piped())
                .stdin(Stdio::null());
            #[cfg(windows)]
            cmd.creation_flags(CREATE_NO_WINDOW);

            let output = cmd.output().await.map_err(|err| {
                AppError::new("CREATE_FAILED", "Could not run xtool new inside WSL.")
                    .with_raw(err.to_string())
            })?;

            if !output.status.success() {
                let raw = format!(
                    "{}\n{}",
                    String::from_utf8_lossy(&output.stdout),
                    String::from_utf8_lossy(&output.stderr)
                );
                return Err(AppError::new(
                    "CREATE_FAILED",
                    "xtool could not create the iOS SwiftUI app.",
                )
                .with_raw(raw));
            }
        }
        ProjectKind::SwiftPackage => {
            std::fs::create_dir_all(&target_dir).map_err(|err| {
                AppError::new("CREATE_FAILED", "Could not create project folder.")
                    .with_raw(err.to_string())
            })?;

            let mut cmd = Command::new("swift");
            cmd.args([
                "package",
                "init",
                "--type",
                "executable",
                "--name",
                &valid_name,
            ])
            .current_dir(clean_path(&target_dir))
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .stdin(Stdio::null());
            #[cfg(windows)]
            cmd.creation_flags(CREATE_NO_WINDOW);

            let output = cmd.output().await.map_err(|err| {
                AppError::new(
                    "SWIFT_MISSING",
                    "Swift for Windows is required to create a Windows console Swift package.",
                )
                .with_raw(err.to_string())
            })?;

            if !output.status.success() {
                return Err(AppError::new("CREATE_FAILED", "swift package init failed.")
                    .with_raw(String::from_utf8_lossy(&output.stderr).to_string()));
            }
        }
    }

    let canonical = canonical_clean(&target_dir).map_err(|err| {
        AppError::new(
            "CREATE_FAILED",
            "Created folder could not be found after scaffolding.",
        )
        .with_raw(err.to_string())
    })?;
    let detected_kind = detect_project_kind(&canonical)?;
    let now = now_unix_secs();

    let project = Project {
        id: Uuid::new_v4().to_string(),
        name: valid_name,
        path: clean_path(&canonical).to_string_lossy().into_owned(),
        kind: detected_kind,
        created_at: now,
        last_opened_at: now,
        github_repo: None,
        last_cloud_run_id: None,
        last_cloud_status: None,
        last_cloud_minutes: None,
    };

    db.insert_project(&project)?;
    db.set_setting(SETTING_ACTIVE_PROJECT, &project.id)?;
    let _ = watcher.watch(app, project.id.clone(), clean_path(&canonical));

    Ok(project)
}

/// Copies a project out of OneDrive into `dest_parent` (default
/// `C:\wswift-projects`), updates its record, re-points the watcher, and
/// leaves the old folder untouched.
/// Validates a single file name (no separators, no traversal, non-empty).
pub fn validate_file_name(name: &str) -> Result<String, AppError> {
    let trimmed = name.trim();
    if trimmed.is_empty()
        || trimmed.len() > 255
        || trimmed.contains('/')
        || trimmed.contains('\\')
        || trimmed == "."
        || trimmed == ".."
        || trimmed.chars().any(|c| {
            c == '\0'
                || c == ':'
                || c == '*'
                || c == '?'
                || c == '"'
                || c == '<'
                || c == '>'
                || c == '|'
        })
    {
        return Err(AppError::new(
            "INVALID_FILE_NAME",
            "Enter a plain file name (no folders, no characters like : * ? \" < > |).",
        ));
    }
    Ok(trimmed.to_string())
}

fn project_file_entry(path: &Path) -> ProjectFileEntry {
    ProjectFileEntry {
        name: path
            .file_name()
            .map(|n| n.to_string_lossy().into_owned())
            .unwrap_or_default(),
        relative_path: String::new(),
        path: clean_path_str(&path.to_string_lossy()),
    }
}

/// Creates an empty file inside `project_root` (parent must be inside).
pub fn create_file_inside(project_root: &Path, path: &Path) -> Result<ProjectFileEntry, AppError> {
    let parent = path
        .parent()
        .ok_or_else(|| AppError::new("INVALID_PATH", "Choose where the new file should go."))?;
    let valid_parent = validate_path_inside_project(project_root, parent)?;
    let name = validate_file_name(
        &path
            .file_name()
            .map(|n| n.to_string_lossy().into_owned())
            .unwrap_or_default(),
    )?;
    let target = valid_parent.join(&name);
    if target.exists() {
        return Err(AppError::new(
            "ALREADY_EXISTS",
            format!("'{name}' already exists in that folder."),
        ));
    }
    std::fs::write(&target, "").map_err(|err| {
        AppError::new("WRITE_FAILED", "Could not create the file.").with_raw(err.to_string())
    })?;
    Ok(project_file_entry(&target))
}

/// Renames a file inside `project_root` (same folder, new plain name).
pub fn rename_file_inside(
    project_root: &Path,
    path: &Path,
    new_name: &str,
) -> Result<ProjectFileEntry, AppError> {
    let valid = validate_path_inside_project(project_root, path)?;
    let name = validate_file_name(new_name)?;
    let parent = valid
        .parent()
        .ok_or_else(|| AppError::new("INVALID_PATH", "That file has no parent folder."))?;
    let target = parent.join(&name);
    if target.exists() {
        return Err(AppError::new(
            "ALREADY_EXISTS",
            format!("'{name}' already exists in that folder."),
        ));
    }
    std::fs::rename(&valid, &target).map_err(|err| {
        AppError::new("WRITE_FAILED", "Could not rename the file.").with_raw(err.to_string())
    })?;
    Ok(project_file_entry(&target))
}

/// Deletes a file inside `project_root` (folders are refused).
pub fn delete_file_inside(project_root: &Path, path: &Path) -> Result<(), AppError> {
    let valid = validate_path_inside_project(project_root, path)?;
    if !valid.is_file() {
        return Err(AppError::new(
            "INVALID_PATH",
            "Only files can be deleted here (folders are left alone).",
        ));
    }
    std::fs::remove_file(&valid).map_err(|err| {
        AppError::new("WRITE_FAILED", "Could not delete the file.").with_raw(err.to_string())
    })
}

#[tauri::command]
pub fn create_project_file(
    db: State<'_, Database>,
    project_id: String,
    path: String,
) -> Result<ProjectFileEntry, AppError> {
    let project = resolve_registered_project(&db, &project_id)?;
    create_file_inside(Path::new(&project.path), Path::new(path.trim()))
}

#[tauri::command]
pub fn rename_project_file(
    db: State<'_, Database>,
    project_id: String,
    path: String,
    new_name: String,
) -> Result<ProjectFileEntry, AppError> {
    let project = resolve_registered_project(&db, &project_id)?;
    rename_file_inside(Path::new(&project.path), Path::new(&path), &new_name)
}

#[tauri::command]
pub fn delete_project_file(
    db: State<'_, Database>,
    project_id: String,
    path: String,
) -> Result<(), AppError> {
    let project = resolve_registered_project(&db, &project_id)?;
    delete_file_inside(Path::new(&project.path), Path::new(&path))
}

#[tauri::command]
pub fn move_project(
    app: AppHandle,
    db: State<'_, Database>,
    watcher: State<'_, ProjectWatcher>,
    project_id: String,
    dest_parent: String,
) -> Result<Project, AppError> {
    if dest_parent.trim().is_empty() {
        return Err(AppError::new(
            "INVALID_PATH",
            "Choose a destination folder for the project.",
        ));
    }
    let project = resolve_registered_project(&db, &project_id)?;
    let moved = relocate_project(&db, &project, Path::new(dest_parent.trim()))?;
    if let Ok(canonical) = canonical_clean(Path::new(&moved.path)) {
        let _ = watcher.watch(app, moved.id.clone(), canonical);
    }
    Ok(moved)
}

#[tauri::command]
pub fn open_in_vscode(db: State<'_, Database>, project_id: String) -> Result<(), AppError> {
    let project = resolve_registered_project(&db, &project_id)?;
    let canonical = canonical_clean(Path::new(&project.path)).map_err(|err| {
        AppError::new("INVALID_PROJECT_ROOT", "Project folder no longer exists.")
            .with_raw(err.to_string())
    })?;

    let clean = clean_path(&canonical);
    let mut cmd = std::process::Command::new("code");
    cmd.arg(&clean).stdout(Stdio::null()).stderr(Stdio::null());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    cmd.spawn().map_err(|err| {
        AppError::new(
            "VSCODE_FAILED",
            "Could not open VS Code (make sure `code` is on PATH).",
        )
        .with_raw(err.to_string())
    })?;

    Ok(())
}

#[tauri::command]
pub fn open_project_folder(db: State<'_, Database>, project_id: String) -> Result<(), AppError> {
    let project = resolve_registered_project(&db, &project_id)?;
    let canonical = canonical_clean(Path::new(&project.path)).map_err(|err| {
        AppError::new("INVALID_PROJECT_ROOT", "Project folder no longer exists.")
            .with_raw(err.to_string())
    })?;

    #[cfg(windows)]
    {
        let clean = clean_path(&canonical);
        std::process::Command::new("explorer")
            .arg(&clean)
            .spawn()
            .map_err(|err| {
                AppError::new("OPEN_FOLDER_FAILED", "Could not open File Explorer.")
                    .with_raw(err.to_string())
            })?;
    }

    Ok(())
}

#[tauri::command]
pub fn list_project_files(
    db: State<'_, Database>,
    project_id: String,
) -> Result<Vec<ProjectFileEntry>, AppError> {
    let project = resolve_registered_project(&db, &project_id)?;
    let canonical = canonical_clean(Path::new(&project.path)).map_err(|err| {
        AppError::new("INVALID_PROJECT_ROOT", "Project folder no longer exists.")
            .with_raw(err.to_string())
    })?;

    let mut files = Vec::new();
    collect_files(&canonical, &canonical, &mut files, 0);
    files.sort_by(|a, b| a.relative_path.cmp(&b.relative_path));
    Ok(files)
}

#[tauri::command]
pub fn read_project_file(
    db: State<'_, Database>,
    project_id: String,
    path: String,
) -> Result<String, AppError> {
    let project = resolve_registered_project(&db, &project_id)?;
    let valid_path = validate_path_inside_project(Path::new(&project.path), Path::new(&path))?;
    std::fs::read_to_string(valid_path).map_err(|err| {
        AppError::new("READ_FAILED", "Could not read file.").with_raw(err.to_string())
    })
}

#[tauri::command]
pub fn write_project_file(
    db: State<'_, Database>,
    project_id: String,
    path: String,
    content: String,
) -> Result<(), AppError> {
    let project = resolve_registered_project(&db, &project_id)?;
    let valid_path = validate_path_inside_project(Path::new(&project.path), Path::new(&path))?;
    std::fs::write(valid_path, content).map_err(|err| {
        AppError::new("WRITE_FAILED", "Could not save file.").with_raw(err.to_string())
    })
}

/// Folders never copied by the "Move project" helper (build output; the
/// old folder is kept untouched, so nothing is lost).
pub const MOVE_EXCLUDED_DIRS: &[&str] = &[".build", "xtool", "node_modules"];

/// Recursively copies `src` to `dst`, skipping excluded directory names and
/// never following symlinks. Returns the number of files copied.
pub fn copy_dir_excluding(src: &Path, dst: &Path, excluded: &[&str]) -> Result<u64, AppError> {
    std::fs::create_dir_all(dst).map_err(|err| {
        AppError::new("COPY_FAILED", "Could not create the destination folder.")
            .with_raw(err.to_string())
    })?;
    let entries = std::fs::read_dir(src).map_err(|err| {
        AppError::new("COPY_FAILED", "Could not read the project folder.").with_raw(err.to_string())
    })?;
    let mut copied = 0u64;
    for entry in entries {
        let entry = entry.map_err(|err| {
            AppError::new("COPY_FAILED", "Could not read a project entry.")
                .with_raw(err.to_string())
        })?;
        let name = entry.file_name();
        let lower = name.to_string_lossy().to_ascii_lowercase();
        if excluded.iter().any(|e| lower == e.to_ascii_lowercase()) {
            continue;
        }
        let from = entry.path();
        let to = dst.join(&name);
        let file_type = entry.file_type().map_err(|err| {
            AppError::new("COPY_FAILED", "Could not inspect a project entry.")
                .with_raw(err.to_string())
        })?;
        if file_type.is_symlink() {
            continue; // never follow links out of the project
        }
        if file_type.is_dir() {
            copied += copy_dir_excluding(&from, &to, excluded)?;
        } else if file_type.is_file() {
            std::fs::copy(&from, &to).map_err(|err| {
                AppError::new("COPY_FAILED", "Could not copy a project file.")
                    .with_raw(err.to_string())
            })?;
            copied += 1;
        }
    }
    Ok(copied)
}

/// Core of the Move helper (no Tauri state): copies the project folder to
/// `dest_parent/<name>` (skipping build output), re-points the DB record,
/// and leaves the old folder untouched. Rolls back the copy on failure.
pub fn relocate_project(
    db: &Database,
    project: &Project,
    dest_parent: &Path,
) -> Result<Project, AppError> {
    let source = canonical_clean(Path::new(&project.path)).map_err(|err| {
        AppError::new("INVALID_PROJECT_ROOT", "Project folder no longer exists.")
            .with_raw(err.to_string())
    })?;
    std::fs::create_dir_all(dest_parent).map_err(|err| {
        AppError::new("COPY_FAILED", "Could not create the destination folder.")
            .with_raw(err.to_string())
    })?;
    let parent = canonical_clean(dest_parent).map_err(|err| {
        AppError::new("INVALID_PATH", "Destination folder could not be found.")
            .with_raw(err.to_string())
    })?;
    let folder_name = source
        .file_name()
        .map(|n| n.to_os_string())
        .ok_or_else(|| AppError::new("INVALID_PROJECT_ROOT", "Project folder has no name."))?;
    let dest = parent.join(&folder_name);

    if dest.starts_with(&source) {
        return Err(AppError::new(
            "INVALID_PATH",
            "Choose a destination outside the project folder.",
        ));
    }
    if dest.exists() {
        return Err(AppError::new(
            "ALREADY_EXISTS",
            format!(
                "'{}' already exists. Rename or delete it first (nothing was changed).",
                clean_path_str(&dest.to_string_lossy())
            ),
        ));
    }

    let copy_result = copy_dir_excluding(&source, &dest, MOVE_EXCLUDED_DIRS);
    if let Err(err) = copy_result {
        let _ = std::fs::remove_dir_all(&dest);
        return Err(err);
    }

    let new_path = clean_path(&dest).to_string_lossy().into_owned();
    if let Err(err) = db.update_project_path(&project.id, &new_path) {
        // Keep the DB consistent: remove the copy we just made.
        let _ = std::fs::remove_dir_all(&dest);
        return Err(err);
    }

    Ok(Project {
        path: new_path,
        ..project.clone()
    })
}

/// Stable (non-randomized) FNV-1a hash used for draft file names, so a
/// draft saved in one session is found again in the next.
pub fn draft_file_name(canonical_path: &Path) -> String {
    let mut hash: u64 = 0xcbf2_9ce4_8422_2325;
    for byte in canonical_path.to_string_lossy().bytes() {
        hash ^= u64::from(byte);
        hash = hash.wrapping_mul(0x0000_0100_0000_01b3);
    }
    format!("draft-{hash:016x}.txt")
}

/// Draft file body: the cleaned canonical path on line 1 (so a stale or
/// mismatched draft is never applied to the wrong file), then the exact
/// draft content.
pub fn encode_draft(clean_path: &str, content: &str) -> String {
    format!("{clean_path}\n{content}")
}

pub fn decode_draft(text: &str, expected_clean_path: &str) -> Option<String> {
    let (first_line, rest) = text.split_once('\n')?;
    if first_line.trim_end_matches('\r') != expected_clean_path {
        return None;
    }
    Some(rest.to_string())
}

fn editor_drafts_dir(app: &AppHandle) -> PathBuf {
    app.path()
        .app_data_dir()
        .map(|dir| dir.join("editor-drafts"))
        .unwrap_or_else(|_| PathBuf::from("editor-drafts"))
}

fn write_draft_atomic(dir: &Path, file_name: &str, body: &str) -> Result<(), AppError> {
    std::fs::create_dir_all(dir).map_err(|err| {
        AppError::new("WRITE_FAILED", "Could not create the drafts folder.")
            .with_raw(err.to_string())
    })?;
    let tmp = dir.join(format!("{file_name}.{}.tmp", uuid::Uuid::new_v4()));
    std::fs::write(&tmp, body).map_err(|err| {
        AppError::new("WRITE_FAILED", "Could not save the editor draft.").with_raw(err.to_string())
    })?;
    let dest = dir.join(file_name);
    if std::fs::rename(&tmp, &dest).is_err() {
        // Fall back to a direct write if rename-over-existing failed.
        let _ = std::fs::remove_file(&tmp);
        std::fs::write(&dest, body).map_err(|err| {
            AppError::new("WRITE_FAILED", "Could not save the editor draft.")
                .with_raw(err.to_string())
        })?;
    }
    Ok(())
}

/// Autosaves one unsaved editor draft into the app-data drafts folder
/// (never into the project). The path is validated inside the project.
#[tauri::command]
pub fn save_editor_draft(
    app: AppHandle,
    db: State<'_, Database>,
    project_id: String,
    path: String,
    content: String,
) -> Result<(), AppError> {
    let project = resolve_registered_project(&db, &project_id)?;
    let valid = validate_path_inside_project(Path::new(&project.path), Path::new(&path))?;
    let clean = clean_path_str(&valid.to_string_lossy());
    let body = encode_draft(&clean, &content);
    write_draft_atomic(&editor_drafts_dir(&app), &draft_file_name(&valid), &body)
}

/// Loads a saved draft for a file, if one exists and matches that file.
#[tauri::command]
pub fn load_editor_draft(
    app: AppHandle,
    db: State<'_, Database>,
    project_id: String,
    path: String,
) -> Result<Option<String>, AppError> {
    let project = resolve_registered_project(&db, &project_id)?;
    let valid = validate_path_inside_project(Path::new(&project.path), Path::new(&path))?;
    let draft_path = editor_drafts_dir(&app).join(draft_file_name(&valid));
    if !draft_path.is_file() {
        return Ok(None);
    }
    let text = std::fs::read_to_string(&draft_path).map_err(|err| {
        AppError::new("READ_FAILED", "Could not read the editor draft.").with_raw(err.to_string())
    })?;
    let clean = clean_path_str(&valid.to_string_lossy());
    Ok(decode_draft(&text, &clean))
}

/// Clears a file's draft (called after a successful save).
#[tauri::command]
pub fn clear_editor_draft(
    app: AppHandle,
    db: State<'_, Database>,
    project_id: String,
    path: String,
) -> Result<(), AppError> {
    let project = resolve_registered_project(&db, &project_id)?;
    let valid = validate_path_inside_project(Path::new(&project.path), Path::new(&path))?;
    let draft_path = editor_drafts_dir(&app).join(draft_file_name(&valid));
    match std::fs::remove_file(&draft_path) {
        Ok(()) => Ok(()),
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(err) => Err(
            AppError::new("WRITE_FAILED", "Could not clear the editor draft.")
                .with_raw(err.to_string()),
        ),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_project_names() {
        assert_eq!(validate_project_name("MyApp").unwrap(), "MyApp");
        assert_eq!(
            validate_project_name("hello_world-2").unwrap(),
            "hello_world-2"
        );

        assert!(validate_project_name("").is_err());
        assert!(validate_project_name("1App").is_err());
        assert!(validate_project_name("My App").is_err());
        assert!(validate_project_name("bad/name").is_err());
        assert!(validate_project_name(&"A".repeat(49)).is_err());
    }

    #[test]
    fn detects_project_kind_from_files() {
        let base = std::env::temp_dir().join(format!("wswift_kind_{}", Uuid::new_v4()));
        let pkg_dir = base.join("pkg");
        let ios_dir = base.join("ios");
        let empty_dir = base.join("empty");
        std::fs::create_dir_all(&pkg_dir).unwrap();
        std::fs::create_dir_all(&ios_dir).unwrap();
        std::fs::create_dir_all(&empty_dir).unwrap();

        std::fs::write(pkg_dir.join("Package.swift"), "// swift-tools-version:6.0").unwrap();
        assert_eq!(
            detect_project_kind(&pkg_dir).unwrap(),
            ProjectKind::SwiftPackage
        );

        std::fs::write(ios_dir.join("Package.swift"), "// swift-tools-version:6.0").unwrap();
        std::fs::write(ios_dir.join("xtool.yml"), "version: 1").unwrap();
        assert_eq!(
            detect_project_kind(&ios_dir).unwrap(),
            ProjectKind::IosXtool
        );

        assert!(detect_project_kind(&empty_dir).is_err());

        let _ = std::fs::remove_dir_all(&base);
    }

    #[cfg(windows)]
    #[test]
    fn collect_files_does_not_follow_symlinked_dirs() {
        let base = std::env::temp_dir().join(format!("wswift_walk_{}", Uuid::new_v4()));
        let proj = base.join("proj");
        let outside = base.join("outside");
        std::fs::create_dir_all(&proj).unwrap();
        std::fs::create_dir_all(&outside).unwrap();
        std::fs::write(proj.join("Main.swift"), "print(1)").unwrap();
        std::fs::write(outside.join("Secret.swift"), "secret").unwrap();
        // Symlink creation may be denied without Developer Mode; skip then.
        if std::os::windows::fs::symlink_dir(&outside, proj.join("link")).is_err() {
            let _ = std::fs::remove_dir_all(&base);
            return;
        }
        std::fs::write(proj.join("Linked.swift"), "x").unwrap();
        #[cfg(windows)]
        {
            let _ = std::os::windows::fs::symlink_file(
                outside.join("Secret.swift"),
                proj.join("linked-file.swift"),
            );
        }

        let mut out = Vec::new();
        collect_files(&proj, &proj, &mut out, 0);
        let names: Vec<&str> = out.iter().map(|f| f.relative_path.as_str()).collect();
        assert!(names.iter().any(|n| n.ends_with("Main.swift")), "{names:?}");
        assert!(
            !names.iter().any(|n| n.contains("Secret")),
            "walk must not follow symlinks outside the project: {names:?}"
        );
        assert!(
            !names.iter().any(|n| n.contains("linked-file")),
            "symlinked files must be skipped: {names:?}"
        );
        let _ = std::fs::remove_dir_all(&base);
    }

    #[test]
    fn draft_names_are_stable_and_path_specific() {
        let a = draft_file_name(Path::new(r"C:\proj\Main.swift"));
        let a2 = draft_file_name(Path::new(r"C:\proj\Main.swift"));
        let b = draft_file_name(Path::new(r"C:\proj\Other.swift"));
        assert_eq!(a, a2);
        assert_ne!(a, b);
        assert!(a.starts_with("draft-") && a.ends_with(".txt"));
    }

    #[test]
    fn draft_encode_decode_roundtrips_and_rejects_mismatch() {
        let content = "line one\nC:\\proj\\Main.swift\ntrailing\n";
        let encoded = encode_draft(r"C:\proj\Main.swift", content);
        assert_eq!(
            decode_draft(&encoded, r"C:\proj\Main.swift").as_deref(),
            Some(content)
        );
        // A draft recorded for another file must never be applied here.
        assert_eq!(decode_draft(&encoded, r"C:\proj\Other.swift"), None);
        assert_eq!(
            decode_draft("no newline at all", r"C:\proj\Main.swift"),
            None
        );
        assert_eq!(decode_draft("", r"C:\proj\Main.swift"), None);
    }

    #[test]
    fn relocates_project_out_of_onedrive_copying_without_build_output() {
        let base = std::env::temp_dir().join(format!("wswift_move_{}", Uuid::new_v4()));
        let onedrive = base.join("OneDrive").join("HelloSwift");
        std::fs::create_dir_all(onedrive.join("Sources")).unwrap();
        std::fs::create_dir_all(onedrive.join(".build").join("junk")).unwrap();
        std::fs::create_dir_all(onedrive.join("xtool")).unwrap();
        std::fs::write(onedrive.join("Package.swift"), "// pkg").unwrap();
        std::fs::write(onedrive.join("Sources").join("A.swift"), "print(1)").unwrap();
        std::fs::write(onedrive.join(".build").join("junk").join("x.o"), "obj").unwrap();
        std::fs::write(onedrive.join("xtool").join("HelloSwift.ipa"), "ipa").unwrap();

        let db = Database::open_in_memory().unwrap();
        let project = Project {
            id: "p1".into(),
            name: "HelloSwift".into(),
            path: onedrive.to_string_lossy().into_owned(),
            kind: ProjectKind::IosXtool,
            created_at: 1,
            last_opened_at: 1,
            github_repo: None,
            last_cloud_run_id: None,
            last_cloud_status: None,
            last_cloud_minutes: None,
        };
        db.insert_project(&project).unwrap();

        let dest_parent = base.join("wswift-projects");
        let moved = relocate_project(&db, &project, &dest_parent).unwrap();
        let new_dir = Path::new(&moved.path);
        // Compare canonical forms: TEMP may be an 8.3 short path on CI.
        let expected_dir =
            crate::services::paths::canonical_clean(&dest_parent.join("HelloSwift")).unwrap();
        assert_eq!(new_dir, expected_dir);
        assert!(new_dir.join("Package.swift").is_file());
        assert!(new_dir.join("Sources").join("A.swift").is_file());
        assert!(
            !new_dir.join(".build").exists(),
            "build output must not be copied"
        );
        assert!(
            !new_dir.join("xtool").exists(),
            "xtool output must not be copied"
        );
        // Old folder is kept untouched.
        assert!(onedrive.join(".build").join("junk").join("x.o").is_file());
        assert!(onedrive.join("xtool").join("HelloSwift.ipa").is_file());
        // DB record re-pointed.
        assert_eq!(db.get_project("p1").unwrap().unwrap().path, moved.path);

        // Moving a project into its own folder is rejected.
        let err = relocate_project(&db, &db.get_project("p1").unwrap().unwrap(), &dest_parent)
            .unwrap_err();
        assert_eq!(err.code, "INVALID_PATH");

        // A different project with the same folder name -> ALREADY_EXISTS,
        // and the existing destination is left untouched.
        let other_src = base.join("Elsewhere").join("HelloSwift");
        std::fs::create_dir_all(&other_src).unwrap();
        std::fs::write(other_src.join("main.swift"), "x").unwrap();
        let other = Project {
            id: "p2".into(),
            path: other_src.to_string_lossy().into_owned(),
            ..project.clone()
        };
        db.insert_project(&other).unwrap();
        let err_exists = relocate_project(&db, &other, &dest_parent).unwrap_err();
        assert_eq!(err_exists.code, "ALREADY_EXISTS");
        assert!(new_dir.join("Package.swift").is_file());

        // Destination inside the source is rejected.
        let err2 = relocate_project(&db, &project, &onedrive.join("inside")).unwrap_err();
        assert_eq!(err2.code, "INVALID_PATH");

        let _ = std::fs::remove_dir_all(&base);
    }

    #[test]
    fn validates_file_names_strictly() {
        assert_eq!(validate_file_name("Main.swift").unwrap(), "Main.swift");
        assert_eq!(validate_file_name(" a-b_c.txt ").unwrap(), "a-b_c.txt");
        for bad in [
            "",
            "..",
            ".",
            "a/b.swift",
            r"a\b.swift",
            "a:b",
            "a*b",
            "x?.swift",
            "a\0b",
        ] {
            assert!(validate_file_name(bad).is_err(), "{bad:?} must be rejected");
        }
    }

    #[test]
    fn file_ops_stay_inside_the_project_root() {
        let base = std::env::temp_dir().join(format!("wswift_fileops_{}", Uuid::new_v4()));
        let proj = base.join("proj");
        let sub = proj.join("Sources").join("App");
        std::fs::create_dir_all(&sub).unwrap();
        std::fs::write(sub.join("Main.swift"), "print(1)").unwrap();
        std::fs::write(base.join("outside.swift"), "secret").unwrap();

        // The outside file can never be renamed or deleted via the app path.
        let err = rename_file_inside(&proj, &proj.join("..").join("outside.swift"), "evil.swift")
            .unwrap_err();
        assert_eq!(err.code, "PATH_OUTSIDE_PROJECT");

        // Create inside works; duplicates are refused.
        let created = create_file_inside(&proj, &sub.join("New.swift")).unwrap();
        assert!(created.path.ends_with("New.swift"));
        assert!(sub.join("New.swift").is_file());
        let dup = create_file_inside(&proj, &sub.join("New.swift")).unwrap_err();
        assert_eq!(dup.code, "ALREADY_EXISTS");

        // Rename inside works and the old name is gone.
        let renamed = rename_file_inside(&proj, &sub.join("Main.swift"), "App.swift").unwrap();
        assert!(renamed.path.ends_with("App.swift"));
        assert!(!sub.join("Main.swift").exists());
        assert!(sub.join("App.swift").is_file());

        // Delete inside works; folders are refused.
        delete_file_inside(&proj, &sub.join("App.swift")).unwrap();
        assert!(!sub.join("App.swift").exists());
        let dir_err = delete_file_inside(&proj, &sub).unwrap_err();
        assert_eq!(dir_err.code, "INVALID_PATH");

        let _ = std::fs::remove_dir_all(&base);
    }

    #[test]
    fn validates_paths_inside_project_root() {
        let base = std::env::temp_dir().join(format!("wswift_path_{}", Uuid::new_v4()));
        let proj = base.join("proj");
        let outside = base.join("outside.txt");
        let inside = proj.join("main.swift");
        std::fs::create_dir_all(&proj).unwrap();
        std::fs::write(&inside, "print(1)").unwrap();
        std::fs::write(&outside, "secret").unwrap();

        assert!(validate_path_inside_project(&proj, &inside).is_ok());
        assert!(validate_path_inside_project(&proj, &outside).is_err());
        assert!(validate_path_inside_project(&proj, &proj.join("..").join("outside.txt")).is_err());

        let _ = std::fs::remove_dir_all(&base);
    }
}
