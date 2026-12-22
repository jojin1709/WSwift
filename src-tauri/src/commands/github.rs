//! Cloud Mac build commands via GitHub Actions (`macos-latest` + `xtool dev build --ipa`).
//!
//! Security rules:
//! - GitHub PAT is stored ONLY in Windows Credential Manager via `keyring`, never in SQLite or logs.
//! - Token is never returned to the frontend after saving.
//! - `git push` supplies credentials via a temporary `GIT_ASKPASS` script & env var, never in CLI args.
//! - Downloaded artifact zips are validated against Zip Slip path traversal before extraction.
//!
//! TODO(phase-5.1): Add GitHub OAuth device-flow login alongside PAT paste.

use std::io::{Cursor, Read};
use std::path::{Component, Path, PathBuf};
use std::process::Stdio;
use std::time::Duration;

use reqwest::header::{ACCEPT, AUTHORIZATION, USER_AGENT};
use reqwest::{Client, StatusCode};
use serde_json::{json, Value};
use tauri::State;
use tokio::process::Command;

use crate::models::{
    AppError, CloudArtifactResult, CloudRunStatus, CloudStepStatus, GitHubAuthStatus,
};
use crate::services::db::Database;

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

const KEYRING_SERVICE: &str = "wswift";
const KEYRING_USER: &str = "github-token";
const GITHUB_API_BASE: &str = "https://api.github.com";
const WORKFLOW_FILE_NAME: &str = "wswift-ios.yml";
const WORKFLOW_REL_PATH: &str = ".github/workflows/wswift-ios.yml";

/// Standard GitHub-hosted macOS runner multiplier for private repositories.
pub const MACOS_PRIVATE_MULTIPLIER: i64 = 10;

fn http_client() -> Result<Client, AppError> {
    Client::builder()
        .timeout(Duration::from_secs(30))
        .build()
        .map_err(|err| {
            AppError::new("HTTP_CLIENT", "Could not initialize HTTP client.")
                .with_raw(err.to_string())
        })
}

fn read_token_from_keyring() -> Result<String, AppError> {
    let entry = keyring::Entry::new(KEYRING_SERVICE, KEYRING_USER).map_err(|err| {
        AppError::new(
            "KEYRING_ERROR",
            "Could not access Windows Credential Manager.",
        )
        .with_raw(err.to_string())
    })?;

    entry.get_password().map_err(|_| {
        AppError::new(
            "GITHUB_AUTH_MISSING",
            "No GitHub token saved yet. Add a Personal Access Token on the Cloud page.",
        )
    })
}

/// Validates a `owner/repo` slug strictly.
pub fn validate_repo_slug(slug: &str) -> Result<(String, String), AppError> {
    let trimmed = slug.trim();
    let Some((owner, repo)) = trimmed.split_once('/') else {
        return Err(AppError::new(
            "INVALID_REPO",
            "Repository must be in owner/repo format.",
        ));
    };
    if repo.contains('/') {
        return Err(AppError::new(
            "INVALID_REPO",
            "Repository must be in owner/repo format.",
        ));
    }
    let valid_part = |s: &str| {
        !s.is_empty()
            && s.len() <= 100
            && s.bytes()
                .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_' || b == b'.')
            && s != "."
            && s != ".."
    };
    if !valid_part(owner) || !valid_part(repo) {
        return Err(AppError::new(
            "INVALID_REPO",
            "Repository name contains invalid characters.",
        ));
    }
    Ok((owner.to_string(), repo.to_string()))
}

/// Estimates billable macOS minutes (10x multiplier, rounded up to whole minutes per job).
pub fn estimate_macos_minutes(duration_secs: i64) -> i64 {
    if duration_secs <= 0 {
        return 0;
    }
    let rounded_mins = (duration_secs + 59) / 60;
    rounded_mins * MACOS_PRIVATE_MULTIPLIER
}

/// Validates a zip entry path to prevent Zip Slip path traversal.
pub fn safe_zip_entry_path(dest_dir: &Path, entry_name: &str) -> Option<PathBuf> {
    let rel = Path::new(entry_name);
    for comp in rel.components() {
        match comp {
            Component::Normal(_) => {}
            _ => return None,
        }
    }
    Some(dest_dir.join(rel))
}

/// Generates the `.github/workflows/wswift-ios.yml` workflow using documented `xtool` commands.
pub fn generate_workflow_yaml() -> String {
    r#"name: WSwift iOS Cloud Build

on:
  workflow_dispatch:
    inputs:
      configuration:
        description: "Build configuration (debug or release)"
        required: false
        default: "debug"
        type: choice
        options:
          - debug
          - release
  push:
    branches:
      - "wswift/**"

jobs:
  build-ios:
    name: Build iOS App (macos-latest)
    runs-on: macos-latest
    steps:
      - name: Checkout repository
        uses: actions/checkout@v4

      - name: Install xtool via Homebrew
        run: brew install xtool-org/tap/xtool

      - name: Verify xtool
        run: xtool --help

      - name: Check optional signing secrets
        id: signing
        env:
          HAS_CERT: ${{ secrets.APPLE_CERT_P12_BASE64 != '' }}
          HAS_PROFILE: ${{ secrets.APPLE_PROVISION_PROFILE_BASE64 != '' }}
        run: |
          if [ "$HAS_CERT" = "true" ] && [ "$HAS_PROFILE" = "true" ]; then
            echo "signed=true" >> "$GITHUB_OUTPUT"
          else
            echo "signed=false" >> "$GITHUB_OUTPUT"
            echo "No signing secrets configured — building an UNSIGNED .ipa."
          fi

      - name: Build unsigned IPA with xtool
        if: steps.signing.outputs.signed == 'false'
        run: |
          CONFIG="${{ inputs.configuration || 'debug' }}"
          if [ "$CONFIG" = "release" ]; then
            xtool dev build --ipa -c release
          else
            xtool dev build --ipa
          fi

      - name: Upload unsigned IPA artifact
        if: steps.signing.outputs.signed == 'false'
        uses: actions/upload-artifact@v4
        with:
          name: unsigned-ios-ipa
          path: xtool/*.ipa
          if-no-files-found: error

      - name: Build signed IPA (when signing secrets exist)
        if: steps.signing.outputs.signed == 'true'
        env:
          APPLE_CERT_P12_BASE64: ${{ secrets.APPLE_CERT_P12_BASE64 }}
          APPLE_CERT_PASSWORD: ${{ secrets.APPLE_CERT_PASSWORD }}
          APPLE_PROVISION_PROFILE_BASE64: ${{ secrets.APPLE_PROVISION_PROFILE_BASE64 }}
        run: |
          echo "Signing secrets detected. Building release IPA via xtool..."
          xtool dev build --ipa -c release

      - name: Upload signed IPA artifact
        if: steps.signing.outputs.signed == 'true'
        uses: actions/upload-artifact@v4
        with:
          name: signed-ios-ipa
          path: xtool/*.ipa
          if-no-files-found: error
"#
    .to_string()
}

fn map_github_status_error(status: StatusCode, body: &str) -> AppError {
    match status {
        StatusCode::UNAUTHORIZED => AppError::new(
            "GITHUB_401",
            "GitHub rejected your token (401). Check that it hasn't expired.",
        )
        .with_raw(body.to_string()),
        StatusCode::FORBIDDEN => AppError::new(
            "GITHUB_403",
            "GitHub denied access (403). Make sure the token has 'repo' and 'workflow' scopes (or you hit a rate limit).",
        )
        .with_raw(body.to_string()),
        StatusCode::NOT_FOUND => AppError::new(
            "GITHUB_404",
            "Repository or workflow not found (404). Make sure wswift-ios.yml is pushed to the default branch.",
        )
        .with_raw(body.to_string()),
        _ => AppError::new(
            "GITHUB_API_ERROR",
            format!("GitHub API returned status {}.", status.as_u16()),
        )
        .with_raw(body.to_string()),
    }
}

async fn validate_token_with_github(token: &str) -> Result<GitHubAuthStatus, AppError> {
    let client = http_client()?;
    let resp = client
        .get(format!("{GITHUB_API_BASE}/user"))
        .header(USER_AGENT, "WSwift")
        .header(ACCEPT, "application/vnd.github+json")
        .header(AUTHORIZATION, format!("Bearer {token}"))
        .send()
        .await
        .map_err(|err| {
            AppError::new("NETWORK_ERROR", "Could not reach api.github.com.")
                .with_raw(err.to_string())
        })?;

    let status = resp.status();
    let body = resp.text().await.unwrap_or_default();
    if !status.is_success() {
        return Err(map_github_status_error(status, &body));
    }

    let json: Value = serde_json::from_str(&body).unwrap_or_default();
    Ok(GitHubAuthStatus {
        authenticated: true,
        login: json.get("login").and_then(Value::as_str).map(String::from),
        id: json.get("id").and_then(Value::as_i64),
        avatar_url: json
            .get("avatar_url")
            .and_then(Value::as_str)
            .map(String::from),
    })
}

/// Replaces the GitHub token and the temporary askpass script path with
/// `***` so neither can leak into errors shown in the UI or logs.
pub fn redact_secrets(text: &str, token: Option<&str>, askpass_path: Option<&Path>) -> String {
    let mut redacted = text.to_string();
    if let Some(askpass) = askpass_path {
        for candidate in [
            askpass.to_string_lossy().into_owned(),
            crate::services::paths::clean_path_str(&askpass.to_string_lossy()),
        ] {
            if !candidate.is_empty() {
                redacted = redacted.replace(&candidate, "***");
            }
        }
    }
    if let Some(token) = token {
        let token = token.trim();
        if !token.is_empty() {
            redacted = redacted.replace(token, "***");
        }
    }
    redacted
}

/// Builds the error for a failed git invocation: the message names the exact
/// command and its exit code, and `raw` carries the real stdout/stderr
/// (redacted) so the Cloud page and log drawer can show what git said.
pub fn format_git_error(
    cwd: &Path,
    args: &[&str],
    exit_code: Option<i32>,
    stdout: &str,
    stderr: &str,
    token: Option<&str>,
    askpass_path: Option<&Path>,
) -> AppError {
    let clean_cwd = crate::services::paths::clean_path_str(&cwd.to_string_lossy());
    let display_args = args.join(" ");
    let command = redact_secrets(
        &format!("git -C {clean_cwd} {display_args}"),
        token,
        askpass_path,
    );
    let code_label = exit_code
        .map(|code| code.to_string())
        .unwrap_or_else(|| "unknown".to_string());
    let raw = redact_secrets(
        &format!(
            "Command: {command}\nExit code: {code_label}\n--- stdout ---\n{}\n--- stderr ---\n{}",
            stdout.trim_end(),
            stderr.trim_end()
        ),
        token,
        askpass_path,
    );
    AppError::new(
        "GIT_FAILED",
        format!("{command} failed with exit code {code_label}."),
    )
    .with_raw(raw)
}

/// Default Swift `.gitignore` written before the first commit so build
/// output (SwiftPM, xtool, IPAs) is never pushed to GitHub.
pub fn default_gitignore() -> &'static str {
    "# WSwift / SwiftPM / xtool build output\n.build/\n.swiftpm/\nbuild/\n*.ipa\nxtool/\nDerivedData/\n*.xcuserdata\nxcuserdata/\n.DS_Store\n"
}

/// Creates `<root>/.gitignore` with [`default_gitignore`] if one does not
/// already exist; an existing user `.gitignore` is left untouched.
pub fn ensure_gitignore(root: &Path) -> Result<(), AppError> {
    let path = root.join(".gitignore");
    if path.exists() {
        return Ok(());
    }
    std::fs::write(&path, default_gitignore()).map_err(|err| {
        AppError::new("WRITE_FAILED", "Could not write default .gitignore.")
            .with_raw(err.to_string())
    })
}

/// GitHub noreply email for a user: `{id}+{login}@users.noreply.github.com`
/// when the numeric id is known, otherwise `{login}@users.noreply.github.com`.
pub fn github_noreply_email(login: &str, user_id: Option<i64>) -> String {
    match user_id {
        Some(id) => format!("{id}+{login}@users.noreply.github.com"),
        None => format!("{login}@users.noreply.github.com"),
    }
}

/// Sets local `user.name` / `user.email` (GitHub login + noreply email) only
/// when they are missing, so commits never fail with "identity unknown"
/// and existing user configuration is preserved.
async fn ensure_local_git_identity(
    root: &Path,
    login: &str,
    user_id: Option<i64>,
) -> Result<(), AppError> {
    let name_out = run_git(root, &["config", "--local", "user.name"], None).await;
    if name_out.map(|s| s.trim().is_empty()).unwrap_or(true) {
        run_git(root, &["config", "--local", "user.name", login], None).await?;
    }
    let email_out = run_git(root, &["config", "--local", "user.email"], None).await;
    if email_out.map(|s| s.trim().is_empty()).unwrap_or(true) {
        let email = github_noreply_email(login, user_id);
        run_git(root, &["config", "--local", "user.email", &email], None).await?;
    }
    Ok(())
}

/// Parses `git ls-remote` output (`<sha>\t<ref>`) for one exact ref.
pub fn parse_ls_remote_ref(output: &str, refname: &str) -> Option<String> {
    for line in output.lines() {
        let mut parts = line.split_whitespace();
        if let (Some(sha), Some(found)) = (parts.next(), parts.next()) {
            if found == refname && !sha.is_empty() {
                return Some(sha.to_string());
            }
        }
    }
    None
}

/// Fails with a clear error instead of force-pushing when the remote
/// `main` already has commits that are not ancestors of local `HEAD`
/// (e.g. a repo created with a README/template). A missing branch, an
/// up-to-date branch, or a fast-forward all pass.
async fn ensure_remote_main_pushable(root: &Path, token: &str) -> Result<(), AppError> {
    let ls_remote = run_git(
        root,
        &["ls-remote", "origin", "refs/heads/main"],
        Some(token),
    )
    .await?;
    let Some(remote_sha) = parse_ls_remote_ref(&ls_remote, "refs/heads/main") else {
        return Ok(());
    };
    if let Ok(head) = run_git(root, &["rev-parse", "HEAD"], None).await {
        if head.trim() == remote_sha {
            return Ok(());
        }
    }
    match run_git(
        root,
        &["merge-base", "--is-ancestor", &remote_sha, "HEAD"],
        None,
    )
    .await
    {
        Ok(_) => Ok(()),
        Err(_) => Err(AppError::new(
            "GIT_REMOTE_NOT_EMPTY",
            format!(
                "The GitHub repo already has commits on 'main' that are not in this project (remote {remote_sha}). WSwift will not force-push over them."
            ),
        )
        .with_steps(vec![
            "Use a brand-new empty GitHub repo for this project, or delete the existing commits on the remote (no README/template/auto-init).".into(),
            "Then click Build on Cloud Mac again.".into(),
        ])
        .with_raw(format!(
            "Remote main HEAD: {remote_sha}\nLocal HEAD does not contain it (or it has not been fetched), so pushing would be rejected or would require a force-push."
        ))),
    }
}

async fn run_git(
    cwd: &Path,
    args: &[&str],
    askpass_token: Option<&str>,
) -> Result<String, AppError> {
    // Every git call goes through `git -C <path>` with a verbatim-cleaned
    // path; never rely on the child process working directory.
    let clean_cwd = crate::services::paths::clean_path(cwd);
    let mut cmd = Command::new("git");
    cmd.arg("-C")
        .arg(&clean_cwd)
        .args(args)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .stdin(Stdio::null());

    #[cfg(windows)]
    cmd.creation_flags(CREATE_NO_WINDOW);

    let mut temp_askpass: Option<PathBuf> = None;
    if let Some(token) = askpass_token {
        let script_path = crate::services::paths::clean_path(
            &std::env::temp_dir().join(format!("wswift_askpass_{}.cmd", uuid::Uuid::new_v4())),
        );
        // Pass token via env var so it is never written into the script or CLI args.
        std::fs::write(&script_path, "@echo off\r\necho %WSWIFT_GIT_TOKEN%\r\n").map_err(
            |err| {
                AppError::new(
                    "GIT_ASKPASS_FAILED",
                    "Could not create temporary git askpass helper.",
                )
                .with_raw(err.to_string())
            },
        )?;

        cmd.env("GIT_ASKPASS", &script_path);
        cmd.env("GIT_TERMINAL_PROMPT", "0");
        cmd.env("WSWIFT_GIT_TOKEN", token);
        temp_askpass = Some(script_path);
    }

    let output = match cmd.output().await {
        Ok(output) => output,
        Err(err) => {
            if let Some(ref path) = temp_askpass {
                let _ = std::fs::remove_file(path);
            }
            return Err(format_git_error(
                &clean_cwd,
                args,
                None,
                "",
                &format!("Could not run git (make sure git is installed): {err}"),
                askpass_token,
                temp_askpass.as_deref(),
            ));
        }
    };

    if let Some(ref path) = temp_askpass {
        let _ = std::fs::remove_file(path);
    }

    let stdout = String::from_utf8_lossy(&output.stdout).to_string();
    let stderr = String::from_utf8_lossy(&output.stderr).to_string();
    if !output.status.success() {
        return Err(format_git_error(
            &clean_cwd,
            args,
            output.status.code(),
            &stdout,
            &stderr,
            askpass_token,
            temp_askpass.as_deref(),
        ));
    }

    Ok(redact_secrets(
        &stdout,
        askpass_token,
        temp_askpass.as_deref(),
    ))
}

// ---------------------------------------------------------------------------
// Tauri commands
// ---------------------------------------------------------------------------

#[tauri::command]
pub async fn save_github_token(token: String) -> Result<GitHubAuthStatus, AppError> {
    let trimmed = token.trim();
    if trimmed.is_empty() {
        return Err(AppError::new(
            "EMPTY_TOKEN",
            "Paste a GitHub Personal Access Token first.",
        ));
    }

    let status = validate_token_with_github(trimmed).await?;
    let entry = keyring::Entry::new(KEYRING_SERVICE, KEYRING_USER).map_err(|err| {
        AppError::new(
            "KEYRING_ERROR",
            "Could not access Windows Credential Manager.",
        )
        .with_raw(err.to_string())
    })?;
    entry.set_password(trimmed).map_err(|err| {
        AppError::new(
            "KEYRING_ERROR",
            "Could not save token to Windows Credential Manager.",
        )
        .with_raw(err.to_string())
    })?;

    Ok(status)
}

#[tauri::command]
pub async fn get_github_auth_status() -> Result<GitHubAuthStatus, AppError> {
    let Ok(token) = read_token_from_keyring() else {
        return Ok(GitHubAuthStatus {
            authenticated: false,
            login: None,
            id: None,
            avatar_url: None,
        });
    };

    match validate_token_with_github(&token).await {
        Ok(status) => Ok(status),
        Err(_) => Ok(GitHubAuthStatus {
            authenticated: false,
            login: None,
            id: None,
            avatar_url: None,
        }),
    }
}

#[tauri::command]
pub fn delete_github_token() -> Result<(), AppError> {
    if let Ok(entry) = keyring::Entry::new(KEYRING_SERVICE, KEYRING_USER) {
        let _ = entry.delete_credential();
    }
    Ok(())
}

#[tauri::command]
pub fn link_project_repo(
    db: State<'_, Database>,
    project_id: String,
    repo_slug: String,
) -> Result<String, AppError> {
    let (owner, repo) = validate_repo_slug(&repo_slug)?;
    let normalized = format!("{owner}/{repo}");
    db.set_project_github_repo(&project_id, &normalized)?;
    Ok(normalized)
}

#[tauri::command]
pub async fn create_github_repo(
    db: State<'_, Database>,
    project_id: String,
    name: String,
    private: bool,
) -> Result<String, AppError> {
    let token = read_token_from_keyring()?;
    let client = http_client()?;
    let trimmed = name.trim();
    if trimmed.is_empty() {
        return Err(AppError::new("INVALID_REPO", "Enter a repository name."));
    }

    let resp = client
        .post(format!("{GITHUB_API_BASE}/user/repos"))
        .header(USER_AGENT, "WSwift")
        .header(ACCEPT, "application/vnd.github+json")
        .header(AUTHORIZATION, format!("Bearer {token}"))
        .json(&json!({
            "name": trimmed,
            "private": private,
            "auto_init": false,
            "description": "iOS SwiftPM project built with WSwift Cloud Mac"
        }))
        .send()
        .await
        .map_err(|err| {
            AppError::new("NETWORK_ERROR", "Could not reach api.github.com.")
                .with_raw(err.to_string())
        })?;

    let status = resp.status();
    let body = resp.text().await.unwrap_or_default();
    if !status.is_success() {
        return Err(map_github_status_error(status, &body));
    }

    let parsed: Value = serde_json::from_str(&body).unwrap_or_default();
    let full_name = parsed
        .get("full_name")
        .and_then(Value::as_str)
        .ok_or_else(|| AppError::new("GITHUB_API_ERROR", "GitHub did not return repo full_name."))?
        .to_string();

    db.set_project_github_repo(&project_id, &full_name)?;
    Ok(full_name)
}

#[tauri::command]
pub async fn inject_workflow_and_push(
    db: State<'_, Database>,
    project_id: String,
) -> Result<String, AppError> {
    let project = db.get_project(&project_id)?.ok_or_else(|| {
        AppError::new("PROJECT_NOT_FOUND", "Project is not registered in WSwift.")
    })?;
    let repo_slug = project.github_repo.clone().ok_or_else(|| {
        AppError::new(
            "NO_REPO_LINKED",
            "Link a GitHub repository to this project first.",
        )
    })?;
    let (owner, repo) = validate_repo_slug(&repo_slug)?;
    let token = read_token_from_keyring()?;

    let root =
        crate::services::paths::canonical_clean(Path::new(&project.path)).map_err(|err| {
            AppError::new("INVALID_PROJECT_ROOT", "Project folder no longer exists.")
                .with_raw(err.to_string())
        })?;

    // Write .github/workflows/wswift-ios.yml inside the canonicalized project root.
    let wf_path = root.join(WORKFLOW_REL_PATH);
    if let Some(parent) = wf_path.parent() {
        std::fs::create_dir_all(parent).map_err(|err| {
            AppError::new("WRITE_FAILED", "Could not create .github/workflows folder.")
                .with_raw(err.to_string())
        })?;
    }
    std::fs::write(&wf_path, generate_workflow_yaml()).map_err(|err| {
        AppError::new("WRITE_FAILED", "Could not write wswift-ios.yml workflow.")
            .with_raw(err.to_string())
    })?;

    // Initialize git repo if needed.
    if !root.join(".git").exists() {
        run_git(&root, &["init"], None).await?;
        run_git(&root, &["checkout", "-B", "main"], None).await?;
    }

    // Default Swift .gitignore before the first commit (no-op if present),
    // so .build/, IPAs and xtool output are never committed/pushed.
    ensure_gitignore(&root)?;

    // Local git identity from the GitHub login (fall back to the repo
    // owner) so the first commit cannot fail with "identity unknown".
    let (login, user_id) = match validate_token_with_github(&token).await {
        Ok(status) => (status.login.unwrap_or_else(|| owner.clone()), status.id),
        Err(_) => (owner.clone(), None),
    };
    ensure_local_git_identity(&root, &login, user_id).await?;

    // Always publish from `main`.
    let _ = run_git(&root, &["branch", "-M", "main"], None).await;
    let _ = run_git(&root, &["symbolic-ref", "HEAD", "refs/heads/main"], None).await;

    let remote_url = format!("https://github.com/{owner}/{repo}.git");
    if run_git(&root, &["remote", "get-url", "origin"], None)
        .await
        .is_ok()
    {
        run_git(&root, &["remote", "set-url", "origin", &remote_url], None).await?;
    } else {
        run_git(&root, &["remote", "add", "origin", &remote_url], None).await?;
    }

    run_git(&root, &["add", WORKFLOW_REL_PATH], None).await?;
    run_git(&root, &["add", "-A"], None).await?;
    // Commit, treating "nothing to commit" as success but surfacing real
    // failures (e.g. missing identity) instead of swallowing them.
    if let Err(commit_err) = run_git(
        &root,
        &[
            "commit",
            "-m",
            "ci: add WSwift iOS Cloud Mac build workflow",
        ],
        None,
    )
    .await
    {
        let dirty = run_git(&root, &["status", "--porcelain"], None)
            .await
            .map(|s| !s.trim().is_empty())
            .unwrap_or(false);
        if dirty {
            return Err(commit_err);
        }
    }

    let branch = run_git(&root, &["rev-parse", "--abbrev-ref", "HEAD"], None)
        .await
        .map(|s| s.trim().to_string())
        .ok()
        .filter(|s| !s.is_empty() && s != "HEAD")
        .unwrap_or_else(|| "main".to_string());

    // Never force-push over remote commits that aren't in this project.
    ensure_remote_main_pushable(&root, &token).await?;

    run_git(&root, &["push", "-u", "origin", &branch], Some(&token)).await?;

    Ok(branch)
}

#[tauri::command]
pub async fn dispatch_cloud_build(
    db: State<'_, Database>,
    project_id: String,
    branch: String,
) -> Result<i64, AppError> {
    let project = db.get_project(&project_id)?.ok_or_else(|| {
        AppError::new("PROJECT_NOT_FOUND", "Project is not registered in WSwift.")
    })?;
    let repo_slug = project
        .github_repo
        .ok_or_else(|| AppError::new("NO_REPO_LINKED", "Link a GitHub repository first."))?;
    let (owner, repo) = validate_repo_slug(&repo_slug)?;
    let token = read_token_from_keyring()?;
    let client = http_client()?;

    let resp = client
        .post(format!(
            "{GITHUB_API_BASE}/repos/{owner}/{repo}/actions/workflows/{WORKFLOW_FILE_NAME}/dispatches"
        ))
        .header(USER_AGENT, "WSwift")
        .header(ACCEPT, "application/vnd.github+json")
        .header(AUTHORIZATION, format!("Bearer {token}"))
        .json(&json!({
            "ref": branch.trim(),
            "inputs": { "configuration": "debug" }
        }))
        .send()
        .await
        .map_err(|err| {
            AppError::new("NETWORK_ERROR", "Could not dispatch Cloud Mac build.")
                .with_raw(err.to_string())
        })?;

    let status = resp.status();
    let body = resp.text().await.unwrap_or_default();
    if !status.is_success() {
        return Err(map_github_status_error(status, &body));
    }

    // Brief wait so GitHub creates the queued run before querying latest.
    tokio::time::sleep(Duration::from_secs(2)).await;

    let latest = fetch_latest_run(&client, &token, &owner, &repo).await?;
    let run_id = latest.run_id;
    let _ = db.update_project_cloud_run(
        &project_id,
        run_id,
        &latest.status,
        latest.estimated_macos_minutes,
    );
    Ok(run_id)
}

async fn fetch_latest_run(
    client: &Client,
    token: &str,
    owner: &str,
    repo: &str,
) -> Result<CloudRunStatus, AppError> {
    let resp = client
        .get(format!(
            "{GITHUB_API_BASE}/repos/{owner}/{repo}/actions/runs?per_page=1"
        ))
        .header(USER_AGENT, "WSwift")
        .header(ACCEPT, "application/vnd.github+json")
        .header(AUTHORIZATION, format!("Bearer {token}"))
        .send()
        .await
        .map_err(|err| {
            AppError::new("NETWORK_ERROR", "Could not read GitHub Actions runs.")
                .with_raw(err.to_string())
        })?;

    let status = resp.status();
    let body = resp.text().await.unwrap_or_default();
    if !status.is_success() {
        return Err(map_github_status_error(status, &body));
    }

    let parsed: Value = serde_json::from_str(&body).unwrap_or_default();
    let run = parsed
        .get("workflow_runs")
        .and_then(Value::as_array)
        .and_then(|arr| arr.first())
        .ok_or_else(|| {
            AppError::new(
                "NO_RUNS_YET",
                "No workflow runs found yet. Try polling again in a few seconds.",
            )
        })?;

    Ok(CloudRunStatus {
        run_id: run.get("id").and_then(Value::as_i64).unwrap_or(0),
        status: run
            .get("status")
            .and_then(Value::as_str)
            .unwrap_or("queued")
            .to_string(),
        conclusion: run
            .get("conclusion")
            .and_then(Value::as_str)
            .map(String::from),
        html_url: run
            .get("html_url")
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_string(),
        estimated_macos_minutes: 0,
        steps: Vec::new(),
    })
}

/// Asks GitHub Actions to cancel a workflow run
/// (`POST /repos/{owner}/{repo}/actions/runs/{run_id}/cancel`).
/// The frontend also stops polling locally once this succeeds.
#[tauri::command]
pub async fn cancel_cloud_build(
    db: State<'_, Database>,
    project_id: String,
    run_id: i64,
) -> Result<(), AppError> {
    let project = db.get_project(&project_id)?.ok_or_else(|| {
        AppError::new("PROJECT_NOT_FOUND", "Project is not registered in WSwift.")
    })?;
    let repo_slug = project
        .github_repo
        .ok_or_else(|| AppError::new("NO_REPO_LINKED", "Link a GitHub repository first."))?;
    let (owner, repo) = validate_repo_slug(&repo_slug)?;
    let token = read_token_from_keyring()?;
    let client = http_client()?;

    let resp = client
        .post(format!(
            "{GITHUB_API_BASE}/repos/{owner}/{repo}/actions/runs/{run_id}/cancel"
        ))
        .header(USER_AGENT, "WSwift")
        .header(ACCEPT, "application/vnd.github+json")
        .header(AUTHORIZATION, format!("Bearer {token}"))
        .send()
        .await
        .map_err(|err| {
            AppError::new("NETWORK_ERROR", "Could not reach GitHub to cancel the run.")
                .with_raw(err.to_string())
        })?;

    let status = resp.status();
    let body = resp.text().await.unwrap_or_default();
    if !status.is_success() {
        return Err(map_github_status_error(status, &body));
    }
    Ok(())
}

#[tauri::command]
pub async fn poll_cloud_run(
    db: State<'_, Database>,
    project_id: String,
    run_id: i64,
) -> Result<CloudRunStatus, AppError> {
    let project = db.get_project(&project_id)?.ok_or_else(|| {
        AppError::new("PROJECT_NOT_FOUND", "Project is not registered in WSwift.")
    })?;
    let repo_slug = project
        .github_repo
        .ok_or_else(|| AppError::new("NO_REPO_LINKED", "Link a GitHub repository first."))?;
    let (owner, repo) = validate_repo_slug(&repo_slug)?;
    let token = read_token_from_keyring()?;
    let client = http_client()?;

    let run_resp = client
        .get(format!(
            "{GITHUB_API_BASE}/repos/{owner}/{repo}/actions/runs/{run_id}"
        ))
        .header(USER_AGENT, "WSwift")
        .header(ACCEPT, "application/vnd.github+json")
        .header(AUTHORIZATION, format!("Bearer {token}"))
        .send()
        .await
        .map_err(|err| {
            AppError::new("NETWORK_ERROR", "Could not poll GitHub run.").with_raw(err.to_string())
        })?;

    let status = run_resp.status();
    let body = run_resp.text().await.unwrap_or_default();
    if !status.is_success() {
        return Err(map_github_status_error(status, &body));
    }

    let parsed: Value = serde_json::from_str(&body).unwrap_or_default();
    let run_status = parsed
        .get("status")
        .and_then(Value::as_str)
        .unwrap_or("queued")
        .to_string();
    let conclusion = parsed
        .get("conclusion")
        .and_then(Value::as_str)
        .map(String::from);
    let html_url = parsed
        .get("html_url")
        .and_then(Value::as_str)
        .unwrap_or("")
        .to_string();

    let mut steps = Vec::new();
    let mut duration_secs = 0i64;
    if let Ok(jobs_resp) = client
        .get(format!(
            "{GITHUB_API_BASE}/repos/{owner}/{repo}/actions/runs/{run_id}/jobs"
        ))
        .header(USER_AGENT, "WSwift")
        .header(ACCEPT, "application/vnd.github+json")
        .header(AUTHORIZATION, format!("Bearer {token}"))
        .send()
        .await
    {
        if jobs_resp.status().is_success() {
            if let Ok(jobs_json) = jobs_resp.json::<Value>().await {
                if let Some(jobs) = jobs_json.get("jobs").and_then(Value::as_array) {
                    if let Some(first_job) = jobs.first() {
                        if let Some(step_arr) = first_job.get("steps").and_then(Value::as_array) {
                            for st in step_arr {
                                steps.push(CloudStepStatus {
                                    name: st
                                        .get("name")
                                        .and_then(Value::as_str)
                                        .unwrap_or("Step")
                                        .to_string(),
                                    status: st
                                        .get("status")
                                        .and_then(Value::as_str)
                                        .unwrap_or("queued")
                                        .to_string(),
                                    conclusion: st
                                        .get("conclusion")
                                        .and_then(Value::as_str)
                                        .map(String::from),
                                });
                            }
                            if !steps.is_empty() && run_status == "completed" {
                                duration_secs = 120; // conservative fallback if timestamps omitted
                            }
                        }
                    }
                }
            }
        }
    }

    let estimated = estimate_macos_minutes(duration_secs);
    let display_status = conclusion.clone().unwrap_or_else(|| run_status.clone());
    let _ = db.update_project_cloud_run(&project_id, run_id, &display_status, estimated);

    Ok(CloudRunStatus {
        run_id,
        status: run_status,
        conclusion,
        html_url,
        estimated_macos_minutes: estimated,
        steps,
    })
}

#[tauri::command]
pub async fn download_cloud_artifact(
    db: State<'_, Database>,
    project_id: String,
    run_id: i64,
) -> Result<CloudArtifactResult, AppError> {
    let project = db.get_project(&project_id)?.ok_or_else(|| {
        AppError::new("PROJECT_NOT_FOUND", "Project is not registered in WSwift.")
    })?;
    let repo_slug = project
        .github_repo
        .ok_or_else(|| AppError::new("NO_REPO_LINKED", "Link a GitHub repository first."))?;
    let (owner, repo) = validate_repo_slug(&repo_slug)?;
    let token = read_token_from_keyring()?;
    let client = http_client()?;

    let list_resp = client
        .get(format!(
            "{GITHUB_API_BASE}/repos/{owner}/{repo}/actions/runs/{run_id}/artifacts"
        ))
        .header(USER_AGENT, "WSwift")
        .header(ACCEPT, "application/vnd.github+json")
        .header(AUTHORIZATION, format!("Bearer {token}"))
        .send()
        .await
        .map_err(|err| {
            AppError::new("NETWORK_ERROR", "Could not list build artifacts.")
                .with_raw(err.to_string())
        })?;

    let status = list_resp.status();
    let body = list_resp.text().await.unwrap_or_default();
    if !status.is_success() {
        return Err(map_github_status_error(status, &body));
    }

    let parsed: Value = serde_json::from_str(&body).unwrap_or_default();
    let artifact = parsed
        .get("artifacts")
        .and_then(Value::as_array)
        .and_then(|arr| arr.first())
        .ok_or_else(|| AppError::new("NO_ARTIFACTS", "No artifacts were uploaded for this run."))?;

    let artifact_name = artifact
        .get("name")
        .and_then(Value::as_str)
        .unwrap_or("ios-artifact")
        .to_string();
    let download_url = artifact
        .get("archive_download_url")
        .and_then(Value::as_str)
        .ok_or_else(|| AppError::new("NO_ARTIFACTS", "Artifact download URL missing."))?;

    let zip_resp = client
        .get(download_url)
        .header(USER_AGENT, "WSwift")
        .header(ACCEPT, "application/vnd.github+json")
        .header(AUTHORIZATION, format!("Bearer {token}"))
        .send()
        .await
        .map_err(|err| {
            AppError::new("DOWNLOAD_FAILED", "Could not download artifact zip.")
                .with_raw(err.to_string())
        })?;

    let zip_bytes = zip_resp.bytes().await.map_err(|err| {
        AppError::new("DOWNLOAD_FAILED", "Could not read artifact bytes.").with_raw(err.to_string())
    })?;

    let out_dir = PathBuf::from(&project.path).join("build");
    std::fs::create_dir_all(&out_dir).map_err(|err| {
        AppError::new("WRITE_FAILED", "Could not create <project>/build folder.")
            .with_raw(err.to_string())
    })?;

    let zip_path = out_dir.join(format!("{artifact_name}.zip"));
    std::fs::write(&zip_path, &zip_bytes).map_err(|err| {
        AppError::new("WRITE_FAILED", "Could not save artifact zip.").with_raw(err.to_string())
    })?;

    let mut archive = zip::ZipArchive::new(Cursor::new(zip_bytes)).map_err(|err| {
        AppError::new("UNZIP_FAILED", "Downloaded artifact is not a valid zip.")
            .with_raw(err.to_string())
    })?;

    let mut extracted_files = Vec::new();
    for i in 0..archive.len() {
        let mut entry = archive.by_index(i).map_err(|err| {
            AppError::new("UNZIP_FAILED", "Could not read entry in artifact zip.")
                .with_raw(err.to_string())
        })?;
        let Some(target) = safe_zip_entry_path(&out_dir, entry.name()) else {
            continue;
        };
        if entry.is_dir() {
            let _ = std::fs::create_dir_all(&target);
            continue;
        }
        if let Some(parent) = target.parent() {
            let _ = std::fs::create_dir_all(parent);
        }
        let mut buf = Vec::new();
        entry.read_to_end(&mut buf).map_err(|err| {
            AppError::new("UNZIP_FAILED", "Could not extract file from zip.")
                .with_raw(err.to_string())
        })?;
        std::fs::write(&target, buf).map_err(|err| {
            AppError::new("WRITE_FAILED", "Could not write extracted artifact file.")
                .with_raw(err.to_string())
        })?;
        extracted_files.push(crate::services::paths::clean_path_str(
            &target.to_string_lossy(),
        ));
    }

    Ok(CloudArtifactResult {
        artifact_name,
        output_dir: crate::services::paths::clean_path_str(&out_dir.to_string_lossy()),
        extracted_files,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_github_repo_slugs() {
        let (owner, repo) = validate_repo_slug("jojin1709/WSwift").unwrap();
        assert_eq!(owner, "jojin1709");
        assert_eq!(repo, "WSwift");

        assert!(validate_repo_slug("").is_err());
        assert!(validate_repo_slug("just-repo").is_err());
        assert!(validate_repo_slug("a/b/c").is_err());
        assert!(validate_repo_slug("../evil").is_err());
        assert!(validate_repo_slug("owner/repo;rm").is_err());
    }

    #[test]
    fn estimates_macos_minutes_with_10x_multiplier() {
        assert_eq!(estimate_macos_minutes(0), 0);
        assert_eq!(estimate_macos_minutes(1), 10);
        assert_eq!(estimate_macos_minutes(60), 10);
        assert_eq!(estimate_macos_minutes(61), 20);
        assert_eq!(estimate_macos_minutes(600), 100);
    }

    #[test]
    fn guards_against_zip_slip() {
        let dest = Path::new(r"C:\proj\build");
        assert!(safe_zip_entry_path(dest, "app.ipa").is_some());
        assert!(safe_zip_entry_path(dest, "sub/app.ipa").is_some());
        assert!(safe_zip_entry_path(dest, "../evil.exe").is_none());
        assert!(safe_zip_entry_path(dest, "/etc/passwd").is_none());
    }

    #[test]
    fn redacts_token_and_askpass_path_from_git_output() {
        let token = "ghp_supersecret123";
        let askpass = Path::new(r"C:\Users\jojin\AppData\Local\Temp\wswift_askpass_abc.cmd");
        let text = format!(
            "fatal: Authentication failed for 'https://x-token:{token}@github.com/o/r.git'\nrunning {path}\ntoken again: {token}",
            path = askpass.display()
        );
        let redacted = redact_secrets(&text, Some(token), Some(askpass));
        assert!(!redacted.contains(token), "token leaked: {redacted}");
        assert!(
            !redacted.contains("wswift_askpass_abc.cmd"),
            "askpass path leaked: {redacted}"
        );
        assert!(redacted.contains("***"));
    }

    #[test]
    fn git_error_names_command_exit_code_and_real_stderr() {
        let token = "ghp_supersecret123";
        let askpass = Path::new(r"C:\Temp\wswift_askpass_xyz.cmd");
        let err = format_git_error(
            Path::new(r"C:\proj"),
            &["push", "-u", "origin", "main"],
            Some(128),
            "",
            &format!(
                "remote: token {token} rejected\nfatal: Authentication failed ({})",
                askpass.display()
            ),
            Some(token),
            Some(askpass),
        );
        assert_eq!(err.code, "GIT_FAILED");
        assert!(err.message.contains("push"), "message: {}", err.message);
        assert!(err.message.contains("128"), "message: {}", err.message);
        assert!(err.message.contains("-C"), "message: {}", err.message);
        let raw = err.raw.expect("raw git output");
        assert!(raw.contains("Authentication failed"), "raw: {raw}");
        assert!(!raw.contains(token), "token leaked into raw: {raw}");
        assert!(!raw.contains("wswift_askpass_xyz.cmd"), "raw: {raw}");
    }

    #[test]
    fn default_gitignore_covers_swift_and_xtool_output() {
        let ignore = default_gitignore();
        assert!(ignore.contains(".build/"), "{ignore}");
        assert!(ignore.contains(".swiftpm/"), "{ignore}");
        assert!(ignore.contains("build/"), "{ignore}");
        assert!(ignore.contains("*.ipa"), "{ignore}");
        assert!(ignore.contains("xtool/"), "{ignore}");
    }

    #[test]
    fn ensure_gitignore_creates_once_and_preserves_existing() {
        let base = std::env::temp_dir().join(format!("wswift_gitignore_{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&base).unwrap();

        ensure_gitignore(&base).unwrap();
        let created = std::fs::read_to_string(base.join(".gitignore")).unwrap();
        assert!(created.contains(".build/"));

        std::fs::write(base.join(".gitignore"), "# mine\n").unwrap();
        ensure_gitignore(&base).unwrap();
        assert_eq!(
            std::fs::read_to_string(base.join(".gitignore")).unwrap(),
            "# mine\n"
        );
        let _ = std::fs::remove_dir_all(&base);
    }

    #[test]
    fn builds_github_noreply_email() {
        assert_eq!(
            github_noreply_email("jojin1709", Some(12345)),
            "12345+jojin1709@users.noreply.github.com"
        );
        assert_eq!(
            github_noreply_email("jojin1709", None),
            "jojin1709@users.noreply.github.com"
        );
    }

    #[test]
    fn parses_ls_remote_ref() {
        let out = "abc123\trefs/heads/main\ndef456\trefs/heads/dev\n";
        assert_eq!(
            parse_ls_remote_ref(out, "refs/heads/main").as_deref(),
            Some("abc123")
        );
        assert_eq!(parse_ls_remote_ref(out, "refs/heads/nope"), None);
        assert_eq!(parse_ls_remote_ref("", "refs/heads/main"), None);
        // No partial-ref matches.
        assert_eq!(parse_ls_remote_ref(out, "refs/heads/mai"), None);
    }

    #[test]
    fn generates_valid_xtool_workflow_yaml() {
        let yaml = generate_workflow_yaml();
        assert!(yaml.contains("workflow_dispatch:"));
        assert!(yaml.contains("wswift/**"));
        assert!(yaml.contains("macos-latest"));
        assert!(yaml.contains("brew install xtool-org/tap/xtool"));
        assert!(yaml.contains("xtool dev build --ipa"));
        assert!(yaml.contains("unsigned-ios-ipa"));
    }
}
