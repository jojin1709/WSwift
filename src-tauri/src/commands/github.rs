// SPDX-License-Identifier: AGPL-3.0-only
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
use tauri::{Manager, State};
use tokio::process::Command;

use crate::models::{
    AppError, CloudArtifactResult, CloudRunStatus, CloudStepStatus, DeviceFlowStart,
    GitHubAuthStatus, PreviewArtifactResult, PreviewMetadata,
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

/// Best-effort peek at the saved GitHub token for redaction purposes
/// (e.g. scrubbing streamed run logs before persisting them). Never
/// returns the token to callers that would expose it; used only to
/// *remove* it from text via `redact_secrets`.
pub(crate) fn peek_github_token() -> Option<String> {
    keyring::Entry::new(KEYRING_SERVICE, KEYRING_USER)
        .ok()
        .and_then(|entry| entry.get_password().ok())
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
        uses: actions/checkout@v7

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
            echo "No signing secrets configured â€” building an UNSIGNED .ipa."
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
        uses: actions/upload-artifact@v7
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
        uses: actions/upload-artifact@v7
        with:
          name: signed-ios-ipa
          path: xtool/*.ipa
          if-no-files-found: error
"#
    .to_string()
}

/// Cloud Preview workflow (simulator screenshots) constants.
pub const PREVIEW_WORKFLOW_FILE_NAME: &str = "wswift-preview.yml";
pub const PREVIEW_WORKFLOW_REL_PATH: &str = ".github/workflows/wswift-preview.yml";
pub const PREVIEW_ARTIFACT_NAME: &str = "simulator-preview";

/// Generates `.github/workflows/wswift-preview.yml`: builds the SwiftPM app
/// for the iOS Simulator on `macos-latest`, launches it with `simctl`, and
/// uploads a screenshot + short screen recording as `simulator-preview`.
pub fn generate_preview_workflow_yaml() -> String {
    r#"name: WSwift Cloud Preview

on:
  workflow_dispatch:

jobs:
  preview:
    name: Simulator preview (macos-latest)
    runs-on: macos-latest
    steps:
      - name: Check out repository
        uses: actions/checkout@v7

      - name: Runner info (Xcode + simulators)
        run: |
          set -euo pipefail
          xcode-select -p
          xcodebuild -version
          xcrun simctl list devices available | grep -E "iPhone" | head -20

      - name: Install xtool
        run: |
          set -euo pipefail
          brew install xtool-org/tap/xtool
          xtool --version

      - name: Ensure Darwin SDK (uses installed Xcode on macOS)
        run: |
          set -euo pipefail
          if ! xtool sdk status; then
            XCODE_APP="$(dirname "$(dirname "$(xcode-select -p)")")"
            echo "Installing SDK from $XCODE_APP"
            xtool sdk install "$XCODE_APP"
          fi
          xtool sdk status

      - name: Build for the iOS Simulator
        run: |
          set -euo pipefail
          xtool dev build --triple arm64-apple-ios-simulator 2>&1 | tee build.log
          APP="$(find xtool -maxdepth 2 -name '*.app' -type d | head -1)"
          echo "APP=$APP"
          test -n "$APP"
          echo "APP=$APP" >> "$GITHUB_ENV"

      - name: Boot simulator
        run: |
          set -euo pipefail
          UDID="$(xcrun simctl list devices available | awk -F '[()]' '/iPhone/ {print $2; exit}')"
          echo "UDID=$UDID"
          test -n "$UDID"
          xcrun simctl boot "$UDID" || true
          xcrun simctl bootstatus "$UDID" -b
          echo "UDID=$UDID" >> "$GITHUB_ENV"

      - name: Install and launch
        run: |
          set -euo pipefail
          BUNDLE_ID="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$APP/Info.plist")"
          echo "BUNDLE_ID=$BUNDLE_ID"
          xcrun simctl install "$UDID" "$APP"
          xcrun simctl launch "$UDID" "$BUNDLE_ID"
          sleep 8

      - name: Capture screenshot
        run: |
          set -euo pipefail
          xcrun simctl io "$UDID" screenshot screenshot.png
          ls -la screenshot.png

      - name: Record short video
        run: |
          set -euo pipefail
          xcrun simctl io "$UDID" recordVideo --codec=h264 --force video.mp4 &
          REC_PID=$!
          sleep 10
          kill -INT "$REC_PID" || true
          wait "$REC_PID" || true
          ls -la video.mp4

      - name: Upload preview artifacts
        uses: actions/upload-artifact@v7
        with:
          name: simulator-preview
          path: |
            screenshot.png
            video.mp4
            build.log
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

/// Optional signing secrets the cloud workflow reads (see generate_workflow_yaml).
pub const SIGNING_SECRET_NAMES: &[&str] = &[
    "APPLE_CERT_P12_BASE64",
    "APPLE_CERT_PASSWORD",
    "APPLE_PROVISION_PROFILE_BASE64",
];

/// Per-secret size cap (GitHub allows 48 MB; signing material is tiny).
pub const MAX_SIGNING_SECRET_BYTES: u64 = 5 * 1024 * 1024;

pub fn validate_signing_secret_name(name: &str) -> Result<(), AppError> {
    if SIGNING_SECRET_NAMES.contains(&name) {
        Ok(())
    } else {
        Err(AppError::new(
            "INVALID_SECRET_NAME",
            format!("'{name}' is not a signing secret WSwift manages."),
        ))
    }
}

fn read_secret_file(path: &str) -> Result<Vec<u8>, AppError> {
    let meta = std::fs::metadata(path.trim()).map_err(|err| {
        AppError::new("FILE_NOT_FOUND", "That signing file could not be found.")
            .with_raw(err.to_string())
    })?;
    if meta.len() > MAX_SIGNING_SECRET_BYTES {
        return Err(AppError::new(
            "FILE_TOO_LARGE",
            "That signing file is larger than 5 MB.",
        ));
    }
    std::fs::read(path.trim()).map_err(|err| {
        AppError::new("READ_FAILED", "Could not read the signing file.").with_raw(err.to_string())
    })
}

async fn get_actions_public_key(
    client: &Client,
    token: &str,
    owner: &str,
    repo: &str,
) -> Result<(String, [u8; 32]), AppError> {
    let resp = client
        .get(format!(
            "{GITHUB_API_BASE}/repos/{owner}/{repo}/actions/secrets/public-key"
        ))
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
    let parsed: Value = serde_json::from_str(&body).unwrap_or_default();
    let key_id = parsed
        .get("key_id")
        .and_then(Value::as_str)
        .ok_or_else(|| AppError::new("GITHUB_API_ERROR", "GitHub did not return a key id."))?
        .to_string();
    let key_b64 = parsed
        .get("key")
        .and_then(Value::as_str)
        .ok_or_else(|| AppError::new("GITHUB_API_ERROR", "GitHub did not return a public key."))?;
    use base64::Engine as _;
    let key_bytes = base64::engine::general_purpose::STANDARD
        .decode(key_b64)
        .map_err(|err| {
            AppError::new("GITHUB_API_ERROR", "GitHub returned an invalid public key.")
                .with_raw(err.to_string())
        })?;
    let key: [u8; 32] = key_bytes.try_into().map_err(|_| {
        AppError::new(
            "GITHUB_API_ERROR",
            "GitHub's public key has the wrong length.",
        )
    })?;
    Ok((key_id, key))
}

/// Encrypts `value` with libsodium sealed-box and uploads it as an
/// Actions secret. The plaintext never leaves this process otherwise.
#[allow(clippy::too_many_arguments)] // one coherent API call (repo, name, value, key)
async fn put_actions_secret(
    client: &Client,
    token: &str,
    owner: &str,
    repo: &str,
    name: &str,
    value: &[u8],
    key_id: &str,
    recipient_key: &[u8; 32],
) -> Result<(), AppError> {
    validate_signing_secret_name(name)?;
    let sealed = crate::services::sealedbox::seal_box(value, recipient_key)?;
    use base64::Engine as _;
    let encrypted_value = base64::engine::general_purpose::STANDARD.encode(sealed);
    let resp = client
        .put(format!(
            "{GITHUB_API_BASE}/repos/{owner}/{repo}/actions/secrets/{name}"
        ))
        .header(USER_AGENT, "WSwift")
        .header(ACCEPT, "application/vnd.github+json")
        .header(AUTHORIZATION, format!("Bearer {token}"))
        .json(&json!({ "encrypted_value": encrypted_value, "key_id": key_id }))
        .send()
        .await
        .map_err(|err| {
            AppError::new("NETWORK_ERROR", "Could not reach api.github.com.")
                .with_raw(err.to_string())
        })?;
    let status = resp.status();
    if !status.is_success() {
        let body = resp.text().await.unwrap_or_default();
        return Err(map_github_status_error(status, &body));
    }
    Ok(())
}

async fn list_actions_secret_names(
    client: &Client,
    token: &str,
    owner: &str,
    repo: &str,
) -> Result<Vec<String>, AppError> {
    let resp = client
        .get(format!(
            "{GITHUB_API_BASE}/repos/{owner}/{repo}/actions/secrets"
        ))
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
    let parsed: Value = serde_json::from_str(&body).unwrap_or_default();
    Ok(parsed
        .get("secrets")
        .and_then(Value::as_array)
        .map(|arr| {
            arr.iter()
                .filter_map(|s| s.get("name").and_then(Value::as_str).map(String::from))
                .collect()
        })
        .unwrap_or_default())
}

/// Which WSwift-managed signing secrets exist in the linked repo.
#[tauri::command]
pub async fn list_signing_secrets(
    db: State<'_, Database>,
    project_id: String,
) -> Result<Vec<String>, AppError> {
    let project = db.get_project(&project_id)?.ok_or_else(|| {
        AppError::new("PROJECT_NOT_FOUND", "Project is not registered in WSwift.")
    })?;
    let repo_slug = project
        .github_repo
        .ok_or_else(|| AppError::new("NO_REPO_LINKED", "Link a GitHub repository first."))?;
    let (owner, repo) = validate_repo_slug(&repo_slug)?;
    let token = read_token_from_keyring()?;
    let client = http_client()?;
    let names = list_actions_secret_names(&client, &token, &owner, &repo).await?;
    Ok(names
        .into_iter()
        .filter(|n| SIGNING_SECRET_NAMES.contains(&n.as_str()))
        .collect())
}

/// Uploads optional signing material (p12 + password + provisioning
/// profile) to the linked repo's Actions secrets. Values are sealed-box
/// encrypted; they are never stored or logged locally.
#[tauri::command]
pub async fn upload_signing_secrets(
    db: State<'_, Database>,
    project_id: String,
    p12_path: Option<String>,
    cert_password: Option<String>,
    profile_path: Option<String>,
) -> Result<Vec<String>, AppError> {
    let project = db.get_project(&project_id)?.ok_or_else(|| {
        AppError::new("PROJECT_NOT_FOUND", "Project is not registered in WSwift.")
    })?;
    let repo_slug = project
        .github_repo
        .ok_or_else(|| AppError::new("NO_REPO_LINKED", "Link a GitHub repository first."))?;
    let (owner, repo) = validate_repo_slug(&repo_slug)?;
    let token = read_token_from_keyring()?;
    let client = http_client()?;
    let (key_id, key) = get_actions_public_key(&client, &token, &owner, &repo).await?;

    let mut uploaded = Vec::new();
    if let Some(path) = p12_path.filter(|p| !p.trim().is_empty()) {
        let bytes = read_secret_file(&path)?;
        put_actions_secret(
            &client,
            &token,
            &owner,
            &repo,
            "APPLE_CERT_P12_BASE64",
            &bytes,
            &key_id,
            &key,
        )
        .await?;
        uploaded.push("APPLE_CERT_P12_BASE64".to_string());
    }
    if let Some(password) = cert_password.filter(|p| !p.is_empty()) {
        put_actions_secret(
            &client,
            &token,
            &owner,
            &repo,
            "APPLE_CERT_PASSWORD",
            password.as_bytes(),
            &key_id,
            &key,
        )
        .await?;
        uploaded.push("APPLE_CERT_PASSWORD".to_string());
    }
    if let Some(path) = profile_path.filter(|p| !p.trim().is_empty()) {
        let bytes = read_secret_file(&path)?;
        put_actions_secret(
            &client,
            &token,
            &owner,
            &repo,
            "APPLE_PROVISION_PROFILE_BASE64",
            &bytes,
            &key_id,
            &key,
        )
        .await?;
        uploaded.push("APPLE_PROVISION_PROFILE_BASE64".to_string());
    }
    if uploaded.is_empty() {
        return Err(AppError::new(
            "EMPTY_SECRET",
            "Choose a .p12 file, a provisioning profile, or enter the certificate password first.",
        ));
    }
    Ok(uploaded)
}

pub const GITHUB_DEVICE_CODE_URL: &str = "https://github.com/login/device/code";
pub const GITHUB_ACCESS_TOKEN_URL: &str = "https://github.com/login/oauth/access_token";

/// Outcome of one device-flow token poll (pure, unit-tested).
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum DeviceTokenOutcome {
    Token(String),
    Pending,
    SlowDown,
    Expired,
    Denied,
    Failed(String),
}

pub fn parse_device_code_response(json: &Value) -> Result<DeviceFlowStart, AppError> {
    let device_code = json
        .get("device_code")
        .and_then(Value::as_str)
        .ok_or_else(|| {
            AppError::new("GITHUB_OAUTH_ERROR", "GitHub did not return a device code.")
                .with_raw(json.to_string())
        })?;
    Ok(DeviceFlowStart {
        device_code: device_code.to_string(),
        user_code: json
            .get("user_code")
            .and_then(Value::as_str)
            .unwrap_or_default()
            .to_string(),
        verification_uri: json
            .get("verification_uri")
            .and_then(Value::as_str)
            .unwrap_or("https://github.com/login/device")
            .to_string(),
        expires_in: json
            .get("expires_in")
            .and_then(Value::as_i64)
            .unwrap_or(900),
        interval: json
            .get("interval")
            .and_then(Value::as_i64)
            .unwrap_or(5)
            .max(5),
    })
}

pub fn parse_device_token_response(json: &Value) -> DeviceTokenOutcome {
    if let Some(token) = json.get("access_token").and_then(Value::as_str) {
        return DeviceTokenOutcome::Token(token.to_string());
    }
    match json.get("error").and_then(Value::as_str).unwrap_or("") {
        "authorization_pending" => DeviceTokenOutcome::Pending,
        "slow_down" => DeviceTokenOutcome::SlowDown,
        "expired_token" => DeviceTokenOutcome::Expired,
        "access_denied" => DeviceTokenOutcome::Denied,
        "" => DeviceTokenOutcome::Failed("GitHub returned no token and no error.".into()),
        other => DeviceTokenOutcome::Failed(
            json.get("error_description")
                .and_then(Value::as_str)
                .unwrap_or(other)
                .to_string(),
        ),
    }
}

fn oauth_client_id(db: &Database) -> Result<String, AppError> {
    db.get_setting(crate::services::db::SETTING_GITHUB_OAUTH_CLIENT_ID)?
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .ok_or_else(|| {
            AppError::new(
                "OAUTH_CLIENT_ID_MISSING",
                "Add your GitHub OAuth App client ID in Settings first (github.com/settings/developers → New OAuth App → enable Device Flow).",
            )
        })
}

/// Starts GitHub device-flow login (`github.com/login/device`).
#[tauri::command]
pub async fn start_github_device_flow(
    db: State<'_, Database>,
) -> Result<DeviceFlowStart, AppError> {
    let client_id = oauth_client_id(&db)?;
    let client = http_client()?;
    let resp = client
        .post(GITHUB_DEVICE_CODE_URL)
        .header(USER_AGENT, "WSwift")
        .header(ACCEPT, "application/json")
        .form(&[
            ("client_id", client_id.as_str()),
            ("scope", "repo workflow"),
        ])
        .send()
        .await
        .map_err(|err| {
            AppError::new("NETWORK_ERROR", "Could not reach github.com.").with_raw(err.to_string())
        })?;
    let status = resp.status();
    let body = resp.text().await.unwrap_or_default();
    if !status.is_success() {
        return Err(map_github_status_error(status, &body));
    }
    let json: Value = serde_json::from_str(&body).map_err(|err| {
        AppError::new(
            "GITHUB_OAUTH_ERROR",
            "GitHub returned an invalid device-code response.",
        )
        .with_raw(err.to_string())
    })?;
    parse_device_code_response(&json)
}

/// Polls the device-flow token endpoint once. `Ok(None)` means "still
/// pending"; on success the token is stored in Credential Manager and the
/// auth status returned.
#[tauri::command]
pub async fn poll_github_device_flow(
    db: State<'_, Database>,
    device_code: String,
) -> Result<Option<GitHubAuthStatus>, AppError> {
    let client_id = oauth_client_id(&db)?;
    let client = http_client()?;
    let resp = client
        .post(GITHUB_ACCESS_TOKEN_URL)
        .header(USER_AGENT, "WSwift")
        .header(ACCEPT, "application/json")
        .form(&[
            ("client_id", client_id.as_str()),
            ("device_code", device_code.as_str()),
            ("grant_type", "urn:ietf:params:oauth:grant-type:device_code"),
        ])
        .send()
        .await
        .map_err(|err| {
            AppError::new("NETWORK_ERROR", "Could not reach github.com.").with_raw(err.to_string())
        })?;
    let status = resp.status();
    let body = resp.text().await.unwrap_or_default();
    if !status.is_success() {
        return Err(map_github_status_error(status, &body));
    }
    let json: Value = serde_json::from_str(&body).unwrap_or_default();
    match parse_device_token_response(&json) {
        DeviceTokenOutcome::Token(token) => {
            let auth = validate_token_with_github(&token).await?;
            let entry = keyring::Entry::new(KEYRING_SERVICE, KEYRING_USER).map_err(|err| {
                AppError::new(
                    "KEYRING_ERROR",
                    "Could not access Windows Credential Manager.",
                )
                .with_raw(err.to_string())
            })?;
            entry.set_password(&token).map_err(|err| {
                AppError::new("KEYRING_ERROR", "Could not save the GitHub token.")
                    .with_raw(err.to_string())
            })?;
            Ok(Some(auth))
        }
        DeviceTokenOutcome::Pending | DeviceTokenOutcome::SlowDown => Ok(None),
        DeviceTokenOutcome::Expired => Err(AppError::new(
            "OAUTH_EXPIRED",
            "The sign-in code expired. Start GitHub sign-in again.",
        )),
        DeviceTokenOutcome::Denied => Err(AppError::new(
            "OAUTH_DENIED",
            "GitHub sign-in was cancelled.",
        )),
        DeviceTokenOutcome::Failed(message) => Err(AppError::new("GITHUB_OAUTH_ERROR", message)),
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
#[allow(clippy::too_many_arguments)] // cohesive git-failure context, one call shape
pub fn format_git_error(
    cwd: &Path,
    args: &[&str],
    exit_code: Option<i32>,
    stdout: &str,
    stderr: &str,
    token: Option<&str>,
    askpass_path: Option<&Path>,
    hooks_disabled: bool,
) -> AppError {
    let clean_cwd = crate::services::paths::clean_path_str(&cwd.to_string_lossy());
    let display_args = args.join(" ");
    let hooks_prefix = if hooks_disabled {
        "-c core.hooksPath=NUL "
    } else {
        ""
    };
    let command = redact_secrets(
        &format!("git -C {clean_cwd} {hooks_prefix}{display_args}"),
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
async fn ensure_remote_main_pushable(
    root: &Path,
    token: &str,
    askpass_dir: &Path,
) -> Result<(), AppError> {
    let ls_remote = run_git_with_dir(
        root,
        &["ls-remote", "origin", "refs/heads/main"],
        Some(token),
        askpass_dir,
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

/// Deletes the askpass script when dropped â€” the â€œfinallyâ€ cleanup for
/// every success, failure, and early-return path in `run_git`.
pub struct AskpassGuard {
    path: PathBuf,
}

impl AskpassGuard {
    pub fn path(&self) -> &Path {
        &self.path
    }
}

impl Drop for AskpassGuard {
    fn drop(&mut self) {
        // Clear the readonly flag first or Windows refuses the delete.
        // (Windows-only: on Unix we restore just the owner-write bit.)
        #[cfg(windows)]
        if let Ok(meta) = std::fs::metadata(&self.path) {
            let mut perms = meta.permissions();
            #[allow(clippy::permissions_set_readonly_false)]
            perms.set_readonly(false);
            let _ = std::fs::set_permissions(&self.path, perms);
        }
        #[cfg(unix)]
        if let Ok(meta) = std::fs::metadata(&self.path) {
            use std::os::unix::fs::PermissionsExt;
            let perms = std::fs::Permissions::from_mode(meta.permissions().mode() | 0o200);
            let _ = std::fs::set_permissions(&self.path, perms);
        }
        let _ = std::fs::remove_file(&self.path);
    }
}

/// Creates the askpass script under the app-private `askpass_dir` with a
/// fresh UUID name via `create_new` (never follows a pre-planted file),
/// then marks it read-only. The token itself is never written to disk â€”
/// the script only echoes the `WSWIFT_GIT_TOKEN` env var, which is set
/// solely on this one git child process.
pub fn create_askpass_script(askpass_dir: &Path) -> Result<AskpassGuard, AppError> {
    std::fs::create_dir_all(askpass_dir).map_err(|err| {
        AppError::new(
            "GIT_ASKPASS_FAILED",
            "Could not create the private askpass folder.",
        )
        .with_raw(err.to_string())
    })?;
    for _ in 0..8 {
        let script_path = askpass_dir.join(format!("wswift_askpass_{}.cmd", uuid::Uuid::new_v4()));
        let mut file = match std::fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&script_path)
        {
            Ok(file) => file,
            Err(err) if err.kind() == std::io::ErrorKind::AlreadyExists => continue,
            Err(err) => {
                return Err(AppError::new(
                    "GIT_ASKPASS_FAILED",
                    "Could not create temporary git askpass helper.",
                )
                .with_raw(err.to_string()));
            }
        };
        use std::io::Write;
        if let Err(err) = file.write_all(b"@echo off\r\necho %WSWIFT_GIT_TOKEN%\r\n") {
            let _ = std::fs::remove_file(&script_path);
            return Err(AppError::new(
                "GIT_ASKPASS_FAILED",
                "Could not create temporary git askpass helper.",
            )
            .with_raw(err.to_string()));
        }
        drop(file);
        // Best-effort hardening: read-only so a same-user process cannot
        // silently swap the script between creation and git's exec.
        if let Ok(meta) = std::fs::metadata(&script_path) {
            let mut perms = meta.permissions();
            perms.set_readonly(true);
            let _ = std::fs::set_permissions(&script_path, perms);
        }
        return Ok(AskpassGuard { path: script_path });
    }
    Err(AppError::new(
        "GIT_ASKPASS_FAILED",
        "Could not create a unique git askpass helper.",
    ))
}

async fn run_git(
    cwd: &Path,
    args: &[&str],
    askpass_token: Option<&str>,
) -> Result<String, AppError> {
    run_git_with_dir(cwd, args, askpass_token, Path::new("")).await
}

async fn run_git_with_dir(
    cwd: &Path,
    args: &[&str],
    askpass_token: Option<&str>,
    askpass_dir: &Path,
) -> Result<String, AppError> {
    // Every git call goes through `git -C <path>` with a verbatim-cleaned
    // path; never rely on the child process working directory.
    // Credentialed calls also disable repo hooks, so a hooks script in a
    // cloned project never runs with the token in its environment.
    let hooks_disabled = askpass_token.is_some();
    let clean_cwd = crate::services::paths::clean_path(cwd);
    let mut cmd = Command::new("git");
    cmd.arg("-C").arg(&clean_cwd);
    if hooks_disabled {
        cmd.arg("-c").arg("core.hooksPath=NUL");
    }
    cmd.args(args)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .stdin(Stdio::null());

    #[cfg(windows)]
    cmd.creation_flags(CREATE_NO_WINDOW);

    let mut askpass_guard: Option<AskpassGuard> = None;
    let mut askpass_path: Option<PathBuf> = None;
    if let Some(token) = askpass_token {
        let guard = create_askpass_script(askpass_dir)?;
        cmd.env("GIT_ASKPASS", guard.path());
        cmd.env("GIT_TERMINAL_PROMPT", "0");
        // One-shot: set only on this git child process, never globally.
        cmd.env("WSWIFT_GIT_TOKEN", token);
        askpass_path = Some(guard.path().to_path_buf());
        askpass_guard = Some(guard);
    }

    let output = match cmd.output().await {
        Ok(output) => output,
        Err(err) => {
            return Err(format_git_error(
                &clean_cwd,
                args,
                None,
                "",
                &format!("Could not run git (make sure git is installed): {err}"),
                askpass_token,
                askpass_path.as_deref(),
                hooks_disabled,
            ));
        }
    };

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
            askpass_path.as_deref(),
            hooks_disabled,
        ));
    }

    let redacted = redact_secrets(&stdout, askpass_token, askpass_path.as_deref());
    drop(askpass_guard);
    Ok(redacted)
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

/// Shared injection path for cloud workflows: writes the workflow file
/// inside the project, commits, and pushes `main` (hardened git credentials).
async fn inject_workflow_file(
    app: tauri::AppHandle,
    db: &Database,
    project_id: &str,
    rel_path: &str,
    content: String,
    commit_message: &str,
) -> Result<String, AppError> {
    let project = db.get_project(project_id)?.ok_or_else(|| {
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

    // Write the workflow inside the canonicalized project root.
    let wf_path = root.join(rel_path);
    if let Some(parent) = wf_path.parent() {
        std::fs::create_dir_all(parent).map_err(|err| {
            AppError::new("WRITE_FAILED", "Could not create .github/workflows folder.")
                .with_raw(err.to_string())
        })?;
    }
    std::fs::write(&wf_path, content).map_err(|err| {
        AppError::new("WRITE_FAILED", format!("Could not write {rel_path}."))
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

    run_git(&root, &["add", rel_path], None).await?;
    run_git(&root, &["add", "-A"], None).await?;
    // Commit, treating "nothing to commit" as success but surfacing real
    // failures (e.g. missing identity) instead of swallowing them.
    if let Err(commit_err) = run_git(&root, &["commit", "-m", commit_message], None).await {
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

    // Askpass scripts live in the app-private data dir, not shared %TEMP%.
    let askpass_dir = app
        .path()
        .app_data_dir()
        .map(|dir| dir.join("askpass"))
        .unwrap_or_else(|_| std::env::temp_dir().join("wswift-askpass"));

    // Never force-push over remote commits that aren't in this project.
    ensure_remote_main_pushable(&root, &token, &askpass_dir).await?;

    run_git_with_dir(
        &root,
        &["push", "-u", "origin", &branch],
        Some(&token),
        &askpass_dir,
    )
    .await?;

    Ok(branch)
}

#[tauri::command]
pub async fn inject_workflow_and_push(
    app: tauri::AppHandle,
    db: State<'_, Database>,
    project_id: String,
) -> Result<String, AppError> {
    inject_workflow_file(
        app,
        &db,
        &project_id,
        WORKFLOW_REL_PATH,
        generate_workflow_yaml(),
        "ci: add WSwift iOS Cloud Mac build workflow",
    )
    .await
}

#[tauri::command]
pub async fn inject_preview_workflow_and_push(
    app: tauri::AppHandle,
    db: State<'_, Database>,
    project_id: String,
) -> Result<String, AppError> {
    inject_workflow_file(
        app,
        &db,
        &project_id,
        PREVIEW_WORKFLOW_REL_PATH,
        generate_preview_workflow_yaml(),
        "ci: add WSwift Cloud Preview workflow",
    )
    .await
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

/// Dispatches the Cloud Preview workflow and returns its run id. Retries a
/// few times on 404 because GitHub can take a moment to index a workflow
/// that was just pushed.
#[tauri::command]
pub async fn dispatch_preview_build(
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

    let mut last_status = StatusCode::NOT_FOUND;
    let mut last_body = String::new();
    for attempt in 0..5 {
        let resp = client
            .post(format!(
                "{GITHUB_API_BASE}/repos/{owner}/{repo}/actions/workflows/{PREVIEW_WORKFLOW_FILE_NAME}/dispatches"
            ))
            .header(USER_AGENT, "WSwift")
            .header(ACCEPT, "application/vnd.github+json")
            .header(AUTHORIZATION, format!("Bearer {token}"))
            .json(&json!({ "ref": branch.trim() }))
            .send()
            .await
            .map_err(|err| {
                AppError::new("NETWORK_ERROR", "Could not dispatch Cloud Preview.")
                    .with_raw(err.to_string())
            })?;
        last_status = resp.status();
        last_body = resp.text().await.unwrap_or_default();
        if last_status.is_success() {
            break;
        }
        if last_status != StatusCode::NOT_FOUND || attempt == 4 {
            return Err(map_github_status_error(last_status, &last_body));
        }
        tokio::time::sleep(Duration::from_secs(3)).await;
    }
    if !last_status.is_success() {
        return Err(AppError::new(
            "PREVIEW_WORKFLOW_MISSING",
            "The Cloud Preview workflow isn't on GitHub yet. Click Preview in cloud again in a few seconds.",
        )
        .with_raw(last_body));
    }

    tokio::time::sleep(Duration::from_secs(2)).await;
    let latest = fetch_latest_run(&client, &token, &owner, &repo).await?;
    Ok(latest.run_id)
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
        head_sha: run
            .get("head_sha")
            .and_then(Value::as_str)
            .map(String::from),
        created_at: run
            .get("created_at")
            .and_then(Value::as_str)
            .map(String::from),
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

    let status = fetch_run_status(&client, &token, &owner, &repo, run_id).await?;
    let display_status = status
        .conclusion
        .clone()
        .unwrap_or_else(|| status.status.clone());
    let _ = db.update_project_cloud_run(
        &project_id,
        run_id,
        &display_status,
        status.estimated_macos_minutes,
    );
    Ok(status)
}

/// Polls a run's status/steps without touching project Cloud fields
/// (used by the Preview flow).
#[tauri::command]
pub async fn poll_preview_run(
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
    fetch_run_status(&client, &token, &owner, &repo, run_id).await
}

async fn fetch_run_status(
    client: &Client,
    token: &str,
    owner: &str,
    repo: &str,
    run_id: i64,
) -> Result<CloudRunStatus, AppError> {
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

    Ok(CloudRunStatus {
        run_id,
        status: run_status,
        conclusion,
        html_url,
        estimated_macos_minutes: estimated,
        steps,
        head_sha: parsed
            .get("head_sha")
            .and_then(Value::as_str)
            .map(String::from),
        created_at: parsed
            .get("created_at")
            .and_then(Value::as_str)
            .map(String::from),
    })
}

/// Artifact download safety limits (security review M2).
pub const MAX_ARTIFACT_COMPRESSED_BYTES: u64 = 200 * 1024 * 1024;
pub const MAX_ARTIFACT_EXTRACTED_BYTES: u64 = 1024 * 1024 * 1024;
pub const MAX_ARTIFACT_ENTRIES: usize = 5000;
/// The downloaded zip is always saved under this fixed name â€” the
/// server-supplied artifact name is display-only, never a path component.
pub const ARTIFACT_ZIP_NAME: &str = "wswift-artifact.zip";

#[derive(Debug, Clone, Copy)]
pub struct ExtractLimits {
    pub max_entries: usize,
    pub max_extracted_bytes: u64,
}

impl Default for ExtractLimits {
    fn default() -> Self {
        Self {
            max_entries: MAX_ARTIFACT_ENTRIES,
            max_extracted_bytes: MAX_ARTIFACT_EXTRACTED_BYTES,
        }
    }
}

/// Only ever send the GitHub Bearer token to the API host itself; the
/// artifact endpoint then redirects to signed storage, which is fetched
/// *without* credentials (see `download_cloud_artifact`).
pub fn validate_artifact_download_url(raw: &str) -> Result<reqwest::Url, AppError> {
    let url = reqwest::Url::parse(raw).map_err(|err| {
        AppError::new(
            "DOWNLOAD_FAILED",
            "GitHub returned an invalid artifact download URL.",
        )
        .with_raw(err.to_string())
    })?;
    if url.scheme() != "https" || url.host_str() != Some("api.github.com") {
        return Err(AppError::new(
            "UNSAFE_DOWNLOAD_URL",
            "Refusing to download the artifact from an unexpected host.",
        )
        .with_raw(raw.to_string()));
    }
    Ok(url)
}

fn validate_artifact_redirect_url(url: &reqwest::Url) -> Result<(), AppError> {
    if url.scheme() != "https" {
        return Err(AppError::new(
            "UNSAFE_DOWNLOAD_URL",
            "Refusing to follow an artifact redirect to a non-HTTPS URL.",
        ));
    }
    Ok(())
}

async fn read_body_capped(
    mut resp: reqwest::Response,
    max_bytes: u64,
) -> Result<Vec<u8>, AppError> {
    if let Some(len) = resp.content_length() {
        if len > max_bytes {
            return Err(AppError::new(
                "ARTIFACT_TOO_LARGE",
                "The downloaded artifact is larger than WSwift allows (200 MB).",
            )
            .with_raw(format!("Content-Length {len} exceeds {max_bytes} bytes.")));
        }
    }
    let mut buf: Vec<u8> = Vec::new();
    while let Some(chunk) = resp.chunk().await.map_err(|err| {
        AppError::new("DOWNLOAD_FAILED", "Could not read artifact bytes.").with_raw(err.to_string())
    })? {
        if buf.len() as u64 + chunk.len() as u64 > max_bytes {
            return Err(AppError::new(
                "ARTIFACT_TOO_LARGE",
                "The downloaded artifact is larger than WSwift allows (200 MB).",
            ));
        }
        buf.extend_from_slice(&chunk);
    }
    Ok(buf)
}

/// Refuses extraction when any existing component of `target`'s parent
/// chain (relative to `base`) is a symlink, or the target itself is one.
fn ensure_no_symlink_in_path(base: &Path, target: &Path) -> Result<(), AppError> {
    let unsafe_err = || {
        AppError::new(
            "UNSAFE_ARTIFACT",
            "Refusing to extract an artifact through a symbolic link.",
        )
    };
    let rel_parent = target
        .parent()
        .and_then(|parent| parent.strip_prefix(base).ok())
        .ok_or_else(unsafe_err)?;
    let mut current = base.to_path_buf();
    for comp in rel_parent.components() {
        current.push(comp.as_os_str());
        if let Ok(meta) = std::fs::symlink_metadata(&current) {
            if meta.file_type().is_symlink() {
                return Err(unsafe_err());
            }
        }
    }
    if let Ok(meta) = std::fs::symlink_metadata(target) {
        if meta.file_type().is_symlink() {
            return Err(unsafe_err());
        }
    }
    Ok(())
}

fn cleanup_partial_extraction(files: &[PathBuf], dirs: &[PathBuf]) {
    for file in files {
        let _ = std::fs::remove_file(file);
    }
    let mut sorted: Vec<&PathBuf> = dirs.iter().collect();
    sorted.sort_by_key(|p| std::cmp::Reverse(p.components().count()));
    for dir in sorted {
        let _ = std::fs::remove_dir(dir);
    }
}

/// Extracts a downloaded artifact zip with entry-count/size caps, symlink
/// refusal (entries and on-disk parents), Zip-Slip protection, and cleanup
/// of every partial file on failure.
pub fn extract_artifact_zip(
    zip_bytes: &[u8],
    out_dir: &Path,
    limits: ExtractLimits,
) -> Result<Vec<String>, AppError> {
    let canonical_out = crate::services::paths::canonical_clean(out_dir).map_err(|err| {
        AppError::new("WRITE_FAILED", "Could not create <project>/build folder.")
            .with_raw(err.to_string())
    })?;

    let mut created_files: Vec<PathBuf> = Vec::new();
    let mut created_dirs: Vec<PathBuf> = Vec::new();
    let result = (|| -> Result<Vec<String>, AppError> {
        let mut archive = zip::ZipArchive::new(Cursor::new(zip_bytes)).map_err(|err| {
            AppError::new("UNZIP_FAILED", "Downloaded artifact is not a valid zip.")
                .with_raw(err.to_string())
        })?;
        if archive.len() > limits.max_entries {
            return Err(AppError::new(
                "ARTIFACT_TOO_LARGE",
                format!(
                    "Artifact has too many entries ({} > {}).",
                    archive.len(),
                    limits.max_entries
                ),
            ));
        }

        let mut extracted_files: Vec<String> = Vec::new();
        let need_cleanup = |_: &[PathBuf], _: &[PathBuf]| {};

        let mut extracted_total: u64 = 0;
        for i in 0..archive.len() {
            let mut entry = archive.by_index(i).map_err(|err| {
                AppError::new("UNZIP_FAILED", "Could not read entry in artifact zip.")
                    .with_raw(err.to_string())
            })?;
            let entry_name = match entry.name() {
                Ok(name) => name.into_owned(),
                Err(_) => {
                    need_cleanup(&created_files, &created_dirs);
                    return Err(AppError::new(
                        "UNSAFE_ARTIFACT",
                        "Artifact contains an entry with an invalid (non-UTF-8) name.",
                    ));
                }
            };
            // Refuse symlink entries outright.
            let is_symlink_entry = entry.is_symlink();
            if is_symlink_entry {
                need_cleanup(&created_files, &created_dirs);
                return Err(AppError::new(
                    "UNSAFE_ARTIFACT",
                    "Refusing to extract an artifact containing a symbolic link.",
                )
                .with_raw(entry_name));
            }
            let Some(target) = safe_zip_entry_path(&canonical_out, &entry_name) else {
                need_cleanup(&created_files, &created_dirs);
                return Err(AppError::new(
                    "UNSAFE_ARTIFACT",
                    "Artifact contains an entry with an unsafe path.",
                )
                .with_raw(entry_name));
            };
            if entry.is_dir() {
                if let Err(err) = ensure_no_symlink_in_path(&canonical_out, &target) {
                    need_cleanup(&created_files, &created_dirs);
                    return Err(err);
                }
                std::fs::create_dir_all(&target).map_err(|err| {
                    AppError::new("WRITE_FAILED", "Could not create folder inside artifact.")
                        .with_raw(err.to_string())
                })?;
                created_dirs.push(target);
                continue;
            }
            let entry_size = entry.size();
            extracted_total += entry_size;
            if extracted_total > limits.max_extracted_bytes {
                need_cleanup(&created_files, &created_dirs);
                return Err(AppError::new(
                    "ARTIFACT_TOO_LARGE",
                    "Extracted artifact would exceed the 1 GB safety limit.",
                ));
            }
            if let Err(err) = ensure_no_symlink_in_path(&canonical_out, &target) {
                need_cleanup(&created_files, &created_dirs);
                return Err(err);
            }
            if let Some(parent) = target.parent() {
                std::fs::create_dir_all(parent).map_err(|err| {
                    AppError::new("WRITE_FAILED", "Could not create folder inside artifact.")
                        .with_raw(err.to_string())
                })?;
                if parent != canonical_out.as_path() {
                    created_dirs.push(parent.to_path_buf());
                }
            }
            let mut buf = Vec::new();
            entry
                .by_ref()
                .take(entry_size.saturating_add(1))
                .read_to_end(&mut buf)
                .map_err(|err| {
                    AppError::new("UNZIP_FAILED", "Could not extract file from zip.")
                        .with_raw(err.to_string())
                })?;
            if buf.len() as u64 > entry_size {
                need_cleanup(&created_files, &created_dirs);
                return Err(AppError::new(
                    "ARTIFACT_TOO_LARGE",
                    "Artifact entry expanded beyond its declared size.",
                ));
            }
            std::fs::write(&target, &buf).map_err(|err| {
                AppError::new("WRITE_FAILED", "Could not write extracted artifact file.")
                    .with_raw(err.to_string())
            })?;
            created_files.push(target.clone());
            extracted_files.push(crate::services::paths::clean_path_str(
                &target.to_string_lossy(),
            ));
        }
        Ok(extracted_files)
    })();

    if result.is_err() {
        cleanup_partial_extraction(&created_files, &created_dirs);
    }
    result
}

/// Downloads one run artifact's zip with the hardened rules (M2): Bearer
/// only to api.github.com, token-free redirect, HTTPS-only, capped size.
async fn fetch_run_artifact_zip(
    client: &Client,
    token: &str,
    owner: &str,
    repo: &str,
    run_id: i64,
    preferred_name: Option<&str>,
) -> Result<(String, Vec<u8>), AppError> {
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
    let artifacts = parsed.get("artifacts").and_then(Value::as_array);
    let artifact = match preferred_name {
        Some(name) => artifacts
            .and_then(|arr| {
                arr.iter()
                    .find(|a| a.get("name").and_then(Value::as_str) == Some(name))
            })
            .ok_or_else(|| {
                AppError::new(
                    "NO_PREVIEW_ARTIFACT",
                    format!("No '{name}' artifact was uploaded for this run."),
                )
            })?,
        None => artifacts.and_then(|arr| arr.first()).ok_or_else(|| {
            AppError::new("NO_ARTIFACTS", "No artifacts were uploaded for this run.")
        })?,
    };

    let artifact_name = artifact
        .get("name")
        .and_then(Value::as_str)
        .unwrap_or("ios-artifact")
        .to_string();
    let download_url = artifact
        .get("archive_download_url")
        .and_then(Value::as_str)
        .ok_or_else(|| AppError::new("NO_ARTIFACTS", "Artifact download URL missing."))?;

    // The Bearer token goes only to api.github.com (validated above);
    // GitHub then redirects to signed storage, fetched without credentials.
    let validated_url = validate_artifact_download_url(download_url)?;
    let no_redirect_client = Client::builder()
        .timeout(Duration::from_secs(60))
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .map_err(|err| {
            AppError::new("HTTP_CLIENT", "Could not initialize HTTP client.")
                .with_raw(err.to_string())
        })?;
    let first_resp = no_redirect_client
        .get(validated_url.clone())
        .header(USER_AGENT, "WSwift")
        .header(ACCEPT, "application/vnd.github+json")
        .header(AUTHORIZATION, format!("Bearer {token}"))
        .send()
        .await
        .map_err(|err| {
            AppError::new("DOWNLOAD_FAILED", "Could not download artifact zip.")
                .with_raw(err.to_string())
        })?;

    let first_status = first_resp.status();
    let zip_bytes = if first_status.is_redirection() {
        let location = first_resp
            .headers()
            .get(reqwest::header::LOCATION)
            .and_then(|value| value.to_str().ok())
            .ok_or_else(|| {
                AppError::new(
                    "DOWNLOAD_FAILED",
                    "Artifact redirect is missing its location.",
                )
            })?
            .to_string();
        let redirect_url = validated_url.join(&location).map_err(|err| {
            AppError::new("DOWNLOAD_FAILED", "Artifact redirect URL is invalid.")
                .with_raw(err.to_string())
        })?;
        validate_artifact_redirect_url(&redirect_url)?;
        // No Authorization header on the redirect target.
        let zip_resp = client
            .get(redirect_url)
            .header(USER_AGENT, "WSwift")
            .header(ACCEPT, "application/vnd.github+json")
            .send()
            .await
            .map_err(|err| {
                AppError::new("DOWNLOAD_FAILED", "Could not download artifact zip.")
                    .with_raw(err.to_string())
            })?;
        if !zip_resp.status().is_success() {
            let status = zip_resp.status();
            let body = zip_resp.text().await.unwrap_or_default();
            return Err(map_github_status_error(status, &body));
        }
        read_body_capped(zip_resp, MAX_ARTIFACT_COMPRESSED_BYTES).await?
    } else if first_status.is_success() {
        read_body_capped(first_resp, MAX_ARTIFACT_COMPRESSED_BYTES).await?
    } else {
        let body = first_resp.text().await.unwrap_or_default();
        return Err(map_github_status_error(first_status, &body));
    };

    Ok((artifact_name, zip_bytes))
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
        .clone()
        .ok_or_else(|| AppError::new("NO_REPO_LINKED", "Link a GitHub repository first."))?;
    let (owner, repo) = validate_repo_slug(&repo_slug)?;
    let token = read_token_from_keyring()?;
    let client = http_client()?;

    let (artifact_name, zip_bytes) =
        fetch_run_artifact_zip(&client, &token, &owner, &repo, run_id, None).await?;

    let out_dir = PathBuf::from(&project.path).join("build");
    std::fs::create_dir_all(&out_dir).map_err(|err| {
        AppError::new("WRITE_FAILED", "Could not create <project>/build folder.")
            .with_raw(err.to_string())
    })?;

    // Fixed on-disk name: the server-supplied artifact name is display-only.
    let zip_path = out_dir.join(ARTIFACT_ZIP_NAME);
    std::fs::write(&zip_path, &zip_bytes).map_err(|err| {
        AppError::new("WRITE_FAILED", "Could not save artifact zip.").with_raw(err.to_string())
    })?;

    let extracted_files = match extract_artifact_zip(&zip_bytes, &out_dir, ExtractLimits::default())
    {
        Ok(files) => files,
        Err(err) => {
            // Clean up the saved zip too when extraction fails.
            let _ = std::fs::remove_file(&zip_path);
            return Err(err);
        }
    };

    Ok(CloudArtifactResult {
        artifact_name,
        output_dir: crate::services::paths::clean_path_str(&out_dir.to_string_lossy()),
        extracted_files,
    })
}

/// Largest preview asset served to the webview as a data: URL.
pub const MAX_PREVIEW_ASSET_BYTES: u64 = 64 * 1024 * 1024;

/// MIME type for preview files that may be shown in-app (images/video).
pub fn preview_asset_mime(path: &str) -> Option<&'static str> {
    let lower = path.to_ascii_lowercase();
    if lower.ends_with(".png") {
        Some("image/png")
    } else if lower.ends_with(".jpg") || lower.ends_with(".jpeg") {
        Some("image/jpeg")
    } else if lower.ends_with(".mp4") {
        Some("video/mp4")
    } else if lower.ends_with(".mov") {
        Some("video/quicktime")
    } else {
        None
    }
}

/// How many previews are kept per project in `<project>/build/preview`.
pub const PREVIEW_HISTORY_KEEP: usize = 5;
pub const PREVIEW_METADATA_FILE: &str = "preview.json";

pub fn parse_preview_metadata(text: &str) -> Option<PreviewMetadata> {
    serde_json::from_str::<PreviewMetadata>(text).ok()
}

fn classify_preview_files(files: &[String]) -> (Vec<String>, Vec<String>) {
    let screenshots = files
        .iter()
        .filter(|f| preview_asset_mime(f).is_some_and(|m| m.starts_with("image/")))
        .cloned()
        .collect();
    let videos = files
        .iter()
        .filter(|f| preview_asset_mime(f).is_some_and(|m| m.starts_with("video/")))
        .cloned()
        .collect();
    (screenshots, videos)
}

fn preview_result_from_dir(
    dir: &Path,
    metadata: PreviewMetadata,
) -> Result<PreviewArtifactResult, AppError> {
    let files: Vec<String> = std::fs::read_dir(dir)
        .map_err(|err| {
            AppError::new("READ_FAILED", "Could not read the preview folder.")
                .with_raw(err.to_string())
        })?
        .flatten()
        .filter(|e| e.file_type().map(|t| t.is_file()).unwrap_or(false))
        .filter(|e| e.file_name() != PREVIEW_METADATA_FILE)
        .map(|e| crate::services::paths::clean_path_str(&dir.join(e.file_name()).to_string_lossy()))
        .collect();
    let (screenshots, videos) = classify_preview_files(&files);
    Ok(PreviewArtifactResult {
        artifact_name: metadata.artifact_name.clone(),
        output_dir: crate::services::paths::clean_path_str(&dir.to_string_lossy()),
        screenshots,
        videos,
        files,
        metadata,
    })
}

/// Deletes the oldest preview folders beyond `keep`, using each folder's
/// `preview.json` `downloadedAt` (fallback: folder modified time).
/// Returns the number of folders removed.
pub fn prune_preview_history(root: &Path, keep: usize) -> Result<usize, AppError> {
    let Ok(entries) = std::fs::read_dir(root) else {
        return Ok(0);
    };
    let mut dirs: Vec<(i64, std::path::PathBuf)> = Vec::new();
    for entry in entries.flatten() {
        let path = entry.path();
        if !entry.file_type().map(|t| t.is_dir()).unwrap_or(false) {
            continue;
        }
        let meta_path = path.join(PREVIEW_METADATA_FILE);
        let stamp = std::fs::read_to_string(&meta_path)
            .ok()
            .and_then(|text| parse_preview_metadata(&text))
            .map(|m| m.downloaded_at)
            .or_else(|| {
                std::fs::metadata(&path)
                    .ok()
                    .and_then(|m| m.modified().ok())
                    .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
                    .map(|d| d.as_secs() as i64)
            })
            .unwrap_or(0);
        dirs.push((stamp, path));
    }
    dirs.sort_by(|a, b| b.0.cmp(&a.0).then_with(|| b.1.cmp(&a.1)));
    let mut removed = 0usize;
    for (_, dir) in dirs.into_iter().skip(keep) {
        if std::fs::remove_dir_all(&dir).is_ok() {
            removed += 1;
        }
    }
    Ok(removed)
}

/// Lists the stored previews (newest first, at most `PREVIEW_HISTORY_KEEP`)
/// so the Preview page can show each one's commit and time.
#[tauri::command]
pub fn list_preview_history(
    db: State<'_, Database>,
    project_id: String,
) -> Result<Vec<PreviewArtifactResult>, AppError> {
    let project = db.get_project(&project_id)?.ok_or_else(|| {
        AppError::new("PROJECT_NOT_FOUND", "Project is not registered in WSwift.")
    })?;
    let preview_root = Path::new(&project.path).join("build").join("preview");
    let Ok(entries) = std::fs::read_dir(&preview_root) else {
        return Ok(Vec::new());
    };
    let mut results = Vec::new();
    for entry in entries.flatten() {
        if !entry.file_type().map(|t| t.is_dir()).unwrap_or(false) {
            continue;
        }
        let dir = entry.path();
        let Ok(text) = std::fs::read_to_string(dir.join(PREVIEW_METADATA_FILE)) else {
            continue;
        };
        let Some(metadata) = parse_preview_metadata(&text) else {
            continue;
        };
        if let Ok(result) = preview_result_from_dir(&dir, metadata) {
            results.push(result);
        }
    }
    results.sort_by_key(|a| std::cmp::Reverse(a.metadata.downloaded_at));
    Ok(results)
}

/// Downloads the `simulator-preview` artifact into
/// `<project>/build/preview/run-<runId>`, writes `preview.json` (commit +
/// time), and keeps only the newest `PREVIEW_HISTORY_KEEP` previews.
#[tauri::command]
pub async fn download_preview_artifact(
    db: State<'_, Database>,
    project_id: String,
    run_id: i64,
    commit_sha: Option<String>,
    created_at: Option<String>,
    html_url: Option<String>,
) -> Result<PreviewArtifactResult, AppError> {
    let project = db.get_project(&project_id)?.ok_or_else(|| {
        AppError::new("PROJECT_NOT_FOUND", "Project is not registered in WSwift.")
    })?;
    let repo_slug = project
        .github_repo
        .clone()
        .ok_or_else(|| AppError::new("NO_REPO_LINKED", "Link a GitHub repository first."))?;
    let (owner, repo) = validate_repo_slug(&repo_slug)?;
    let token = read_token_from_keyring()?;
    let client = http_client()?;

    let (artifact_name, zip_bytes) = fetch_run_artifact_zip(
        &client,
        &token,
        &owner,
        &repo,
        run_id,
        Some(PREVIEW_ARTIFACT_NAME),
    )
    .await?;

    let preview_root = PathBuf::from(&project.path).join("build").join("preview");
    let out_dir = preview_root.join(format!("run-{run_id}"));
    // Re-downloading the same run replaces its folder.
    if out_dir.exists() {
        let _ = std::fs::remove_dir_all(&out_dir);
    }
    std::fs::create_dir_all(&out_dir).map_err(|err| {
        AppError::new(
            "WRITE_FAILED",
            "Could not create <project>/build/preview folder.",
        )
        .with_raw(err.to_string())
    })?;

    let files = extract_artifact_zip(&zip_bytes, &out_dir, ExtractLimits::default())?;
    let metadata = PreviewMetadata {
        run_id,
        artifact_name,
        commit_sha,
        created_at,
        downloaded_at: crate::services::db::now_unix_secs(),
        html_url,
    };
    std::fs::write(
        out_dir.join(PREVIEW_METADATA_FILE),
        serde_json::to_string_pretty(&metadata).unwrap_or_default(),
    )
    .map_err(|err| {
        AppError::new("WRITE_FAILED", "Could not save preview metadata.").with_raw(err.to_string())
    })?;

    // Keep only the newest previews for this project.
    let _ = prune_preview_history(&preview_root, PREVIEW_HISTORY_KEEP);

    let (screenshots, videos) = classify_preview_files(&files);
    Ok(PreviewArtifactResult {
        artifact_name: metadata.artifact_name.clone(),
        output_dir: crate::services::paths::clean_path_str(&out_dir.to_string_lossy()),
        screenshots,
        videos,
        files,
        metadata,
    })
}

/// Reads a preview file (inside `<project>/build/preview`) as a data: URL so
/// images/video render in the webview under the strict CSP (`img-src`/`media-src`
/// data:). Path traversal outside the preview folder is rejected.
#[tauri::command]
pub fn read_preview_asset(
    db: State<'_, Database>,
    project_id: String,
    path: String,
) -> Result<String, AppError> {
    let project = db.get_project(&project_id)?.ok_or_else(|| {
        AppError::new("PROJECT_NOT_FOUND", "Project is not registered in WSwift.")
    })?;
    let valid = crate::commands::project::validate_path_inside_project(
        Path::new(&project.path),
        Path::new(&path),
    )?;
    let preview_root = crate::services::paths::canonical_clean(
        &Path::new(&project.path).join("build").join("preview"),
    )
    .map_err(|_| {
        AppError::new(
            "FILE_NOT_FOUND",
            "No preview has been downloaded for this project yet.",
        )
    })?;
    if !valid.starts_with(&preview_root) {
        return Err(AppError::new(
            "PATH_OUTSIDE_PROJECT",
            "Access denied: only files in <project>/build/preview can be shown.",
        ));
    }
    let mime = preview_asset_mime(&valid.to_string_lossy()).ok_or_else(|| {
        AppError::new(
            "UNSUPPORTED_ASSET",
            "Only PNG/JPEG images and MP4/MOV videos can be shown in-app.",
        )
    })?;
    let meta = std::fs::metadata(&valid).map_err(|err| {
        AppError::new("FILE_NOT_FOUND", "That preview file no longer exists.")
            .with_raw(err.to_string())
    })?;
    if meta.len() > MAX_PREVIEW_ASSET_BYTES {
        return Err(AppError::new(
            "ASSET_TOO_LARGE",
            "That preview file is too large to show in-app (max 64 MB).",
        ));
    }
    let bytes = std::fs::read(&valid).map_err(|err| {
        AppError::new("READ_FAILED", "Could not read the preview file.").with_raw(err.to_string())
    })?;
    use base64::Engine as _;
    let encoded = base64::engine::general_purpose::STANDARD.encode(bytes);
    Ok(format!("data:{mime};base64,{encoded}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_device_flow_responses() {
        let start = parse_device_code_response(&serde_json::json!({
            "device_code": "dev123",
            "user_code": "ABCD-1234",
            "verification_uri": "https://github.com/login/device",
            "expires_in": 900,
            "interval": 5
        }))
        .unwrap();
        assert_eq!(start.user_code, "ABCD-1234");
        assert_eq!(start.interval, 5);
        // Missing device_code is an error; tiny intervals are clamped to 5.
        assert!(parse_device_code_response(&serde_json::json!({})).is_err());
        let clamped = parse_device_code_response(&serde_json::json!({
            "device_code": "d", "interval": 1
        }))
        .unwrap();
        assert_eq!(clamped.interval, 5);

        assert_eq!(
            parse_device_token_response(&serde_json::json!({"error": "authorization_pending"})),
            DeviceTokenOutcome::Pending
        );
        assert_eq!(
            parse_device_token_response(&serde_json::json!({"error": "slow_down"})),
            DeviceTokenOutcome::SlowDown
        );
        assert_eq!(
            parse_device_token_response(&serde_json::json!({"error": "expired_token"})),
            DeviceTokenOutcome::Expired
        );
        assert_eq!(
            parse_device_token_response(&serde_json::json!({"error": "access_denied"})),
            DeviceTokenOutcome::Denied
        );
        assert_eq!(
            parse_device_token_response(&serde_json::json!({"access_token": "gho_x"})),
            DeviceTokenOutcome::Token("gho_x".into())
        );
        assert!(matches!(
            parse_device_token_response(&serde_json::json!({"error": "incorrect_client_credentials", "error_description": "bad client"})),
            DeviceTokenOutcome::Failed(msg) if msg == "bad client"
        ));
    }

    #[test]
    fn validates_signing_secret_names() {
        for name in SIGNING_SECRET_NAMES {
            assert!(validate_signing_secret_name(name).is_ok(), "{name}");
        }
        assert!(validate_signing_secret_name("GITHUB_TOKEN").is_err());
        assert!(validate_signing_secret_name("../x").is_err());
        assert!(validate_signing_secret_name("").is_err());
    }

    #[test]
    fn reads_secret_files_and_rejects_missing_ones() {
        let dir = std::env::temp_dir().join(format!("wswift_secret_{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let ok = dir.join("cert.p12");
        std::fs::write(&ok, b"p12-bytes").unwrap();
        assert_eq!(
            read_secret_file(&ok.to_string_lossy()).unwrap(),
            b"p12-bytes"
        );
        let missing = read_secret_file(&dir.join("missing.p12").to_string_lossy()).unwrap_err();
        assert_eq!(missing.code, "FILE_NOT_FOUND");
        let _ = std::fs::remove_dir_all(&dir);
    }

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
    fn askpass_script_is_private_create_new_and_deleted_on_drop() {
        let dir =
            std::env::temp_dir().join(format!("wswift_askpass_test_{}", uuid::Uuid::new_v4()));
        let guard = create_askpass_script(&dir).unwrap();
        let path = guard.path().to_path_buf();
        assert!(
            path.starts_with(&dir),
            "script must live in the private dir"
        );
        assert!(path.exists());
        let content = std::fs::read_to_string(&path).unwrap();
        assert!(content.contains("%WSWIFT_GIT_TOKEN%"));
        assert!(
            !content.contains("ghp_"),
            "token must never be written to disk"
        );

        drop(guard);
        assert!(!path.exists(), "guard drop must delete the script");
        let _ = std::fs::remove_dir_all(&dir);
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
            true,
        );
        assert_eq!(err.code, "GIT_FAILED");
        assert!(
            err.message.contains("core.hooksPath=NUL"),
            "credentialed calls must disable hooks: {}",
            err.message
        );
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

    fn make_zip(entries: &[(&str, &[u8])]) -> Vec<u8> {
        make_zip_with_symlink(entries, None)
    }

    fn make_zip_with_symlink(entries: &[(&str, &[u8])], symlink: Option<&str>) -> Vec<u8> {
        use std::io::Write;
        let mut writer = zip::ZipWriter::new(Cursor::new(Vec::new()));
        let options = zip::write::SimpleFileOptions::default();
        for (name, data) in entries {
            writer.start_file(*name, options).unwrap();
            writer.write_all(data).unwrap();
        }
        if let Some(link_name) = symlink {
            let link_options = zip::write::SimpleFileOptions::default().unix_permissions(0o120777);
            writer.start_file(link_name, link_options).unwrap();
            writer.write_all(b"/etc/passwd").unwrap();
        }
        let mut bytes = writer.finish().unwrap().into_inner();
        if let Some(link_name) = symlink {
            // zip-rs masks unix_permissions to rwx bits when writing, so
            // patch the central-directory external attributes directly to
            // craft a real S_IFLNK entry (external attrs at offset 38 in
            // each PK\x01\x02 record; filename length at offset 28).
            let mut i = 0;
            while i + 46 <= bytes.len() {
                if &bytes[i..i + 4] == b"PK\x01\x02" {
                    let name_len = u16::from_le_bytes([bytes[i + 28], bytes[i + 29]]) as usize;
                    let name_start = i + 46;
                    if name_start + name_len <= bytes.len()
                        && &bytes[name_start..name_start + name_len] == link_name.as_bytes()
                    {
                        // Host-OS byte (offset 5) must say Unix (3), or
                        // zip 9's unix_mode() returns None (Windows writer).
                        bytes[i + 5] = 3;
                        let mode: u32 = 0o120777 << 16;
                        bytes[i + 38..i + 42].copy_from_slice(&mode.to_le_bytes());
                    }
                    i += 4;
                } else {
                    i += 1;
                }
            }
        }
        bytes
    }

    fn temp_out_dir(tag: &str) -> PathBuf {
        let dir = std::env::temp_dir()
            .join(format!("wswift_extract_{tag}_{}", uuid::Uuid::new_v4()))
            .join("out");
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn artifact_download_url_must_be_https_api_github() {
        assert!(validate_artifact_download_url(
            "https://api.github.com/repos/o/r/actions/artifacts/1/zip"
        )
        .is_ok());
        assert!(validate_artifact_download_url("http://api.github.com/x").is_err());
        assert!(validate_artifact_download_url("https://evil.example/x").is_err());
        assert!(validate_artifact_download_url("https://api.github.com@evil.example/x").is_err());
        assert!(validate_artifact_download_url("not a url").is_err());
    }

    #[test]
    fn artifact_zip_uses_fixed_name() {
        assert_eq!(ARTIFACT_ZIP_NAME, "wswift-artifact.zip");
        assert!(!ARTIFACT_ZIP_NAME.contains(".."));
        assert!(!ARTIFACT_ZIP_NAME.contains('/'));
    }

    #[test]
    fn extract_zip_happy_path() {
        let out = temp_out_dir("ok");
        let zip = make_zip(&[("app.ipa", b"ipa-bytes"), ("sub/readme.txt", b"hi")]);
        let files = extract_artifact_zip(&zip, &out, ExtractLimits::default()).unwrap();
        assert_eq!(files.len(), 2);
        assert_eq!(std::fs::read(out.join("app.ipa")).unwrap(), b"ipa-bytes");
        assert_eq!(std::fs::read(out.join("sub/readme.txt")).unwrap(), b"hi");
        let _ = std::fs::remove_dir_all(out.parent().unwrap());
    }

    #[test]
    fn extract_zip_slip_entry_fails_and_cleans_partial_files() {
        let out = temp_out_dir("slip");
        let zip = make_zip(&[("good.txt", b"good"), ("../evil.txt", b"evil")]);
        let err = extract_artifact_zip(&zip, &out, ExtractLimits::default()).unwrap_err();
        assert_eq!(err.code, "UNSAFE_ARTIFACT");
        assert!(
            !out.join("good.txt").exists(),
            "partial extraction must be cleaned up"
        );
        assert!(!out.parent().unwrap().join("evil.txt").exists());
        let _ = std::fs::remove_dir_all(out.parent().unwrap());
    }

    #[test]
    fn extract_zip_refuses_symlink_entries() {
        let out = temp_out_dir("symlink-entry");
        let zip = make_zip_with_symlink(&[("good.txt", b"good")], Some("link"));
        let err = extract_artifact_zip(&zip, &out, ExtractLimits::default()).unwrap_err();
        assert_eq!(err.code, "UNSAFE_ARTIFACT");
        assert!(
            !out.join("good.txt").exists(),
            "partial extraction must be cleaned up"
        );
        let _ = std::fs::remove_dir_all(out.parent().unwrap());
    }

    #[test]
    fn extract_zip_enforces_entry_and_size_limits() {
        let out = temp_out_dir("limits-entries");
        let zip = make_zip(&[("a.txt", b"a"), ("b.txt", b"b"), ("c.txt", b"c")]);
        let limits = ExtractLimits {
            max_entries: 2,
            max_extracted_bytes: 1024,
        };
        let err = extract_artifact_zip(&zip, &out, limits).unwrap_err();
        assert_eq!(err.code, "ARTIFACT_TOO_LARGE");
        let _ = std::fs::remove_dir_all(out.parent().unwrap());

        let out2 = temp_out_dir("limits-size");
        let zip2 = make_zip(&[("big.bin", b"0123456789abcdef")]);
        let limits2 = ExtractLimits {
            max_entries: 10,
            max_extracted_bytes: 8,
        };
        let err2 = extract_artifact_zip(&zip2, &out2, limits2).unwrap_err();
        assert_eq!(err2.code, "ARTIFACT_TOO_LARGE");
        assert!(!out2.join("big.bin").exists());
        let _ = std::fs::remove_dir_all(out2.parent().unwrap());
    }

    #[cfg(windows)]
    #[test]
    fn extract_zip_refuses_writing_through_symlinked_dir() {
        let base = std::env::temp_dir().join(format!(
            "wswift_extract_symlink_parent_{}",
            uuid::Uuid::new_v4()
        ));
        let outside = base.join("outside");
        let out = base.join("out");
        std::fs::create_dir_all(&outside).unwrap();
        std::fs::create_dir_all(&out).unwrap();
        // Creating a symlink may be denied without Developer Mode; skip then.
        if std::os::windows::fs::symlink_dir(&outside, out.join("link")).is_err() {
            let _ = std::fs::remove_dir_all(&base);
            return;
        }
        let zip = make_zip(&[("link/pwned.txt", b"pwned")]);
        let err = extract_artifact_zip(&zip, &out, ExtractLimits::default()).unwrap_err();
        assert_eq!(err.code, "UNSAFE_ARTIFACT");
        assert!(!outside.join("pwned.txt").exists());
        let _ = std::fs::remove_dir_all(&base);
    }

    #[test]
    fn parses_preview_metadata_round_trip() {
        let meta = PreviewMetadata {
            run_id: 42,
            artifact_name: PREVIEW_ARTIFACT_NAME.into(),
            commit_sha: Some("abc1234".into()),
            created_at: Some("2026-12-23T10:00:00Z".into()),
            downloaded_at: 1_700_000_000,
            html_url: Some("https://github.com/o/r/actions/runs/42".into()),
        };
        let json = serde_json::to_string_pretty(&meta).unwrap();
        assert_eq!(parse_preview_metadata(&json), Some(meta));
        assert_eq!(parse_preview_metadata("not json"), None);
        assert_eq!(parse_preview_metadata("{}"), None);
    }

    #[test]
    fn prunes_preview_history_to_newest_five() {
        let base = std::env::temp_dir().join(format!("wswift_prune_{}", uuid::Uuid::new_v4()));
        let root = base.join("preview");
        std::fs::create_dir_all(&root).unwrap();
        for i in 1..=7i64 {
            let dir = root.join(format!("run-{i}"));
            std::fs::create_dir_all(&dir).unwrap();
            std::fs::write(dir.join("screenshot.png"), b"x").unwrap();
            let meta = PreviewMetadata {
                run_id: i,
                artifact_name: PREVIEW_ARTIFACT_NAME.into(),
                commit_sha: None,
                created_at: None,
                downloaded_at: 1000 + i, // run-7 is newest
                html_url: None,
            };
            std::fs::write(
                dir.join(PREVIEW_METADATA_FILE),
                serde_json::to_string(&meta).unwrap(),
            )
            .unwrap();
        }
        // A stray non-directory file is ignored.
        std::fs::write(root.join("stray.txt"), b"x").unwrap();

        let removed = prune_preview_history(&root, 5).unwrap();
        assert_eq!(removed, 2);
        for i in 1..=2i64 {
            assert!(
                !root.join(format!("run-{i}")).exists(),
                "run-{i} should be pruned"
            );
        }
        for i in 3..=7i64 {
            assert!(
                root.join(format!("run-{i}")).exists(),
                "run-{i} should be kept"
            );
        }
        assert!(root.join("stray.txt").exists());

        // Pruning again is a no-op.
        assert_eq!(prune_preview_history(&root, 5).unwrap(), 0);
        let _ = std::fs::remove_dir_all(&base);
    }

    #[test]
    fn generates_preview_workflow_with_simulator_steps() {
        let yaml = generate_preview_workflow_yaml();
        for needle in [
            "workflow_dispatch:",
            "macos-latest",
            "arm64-apple-ios-simulator",
            "simctl boot",
            "simctl bootstatus",
            "simctl install",
            "simctl launch",
            "simctl io",
            "screenshot.png",
            "recordVideo",
            "simulator-preview",
            "upload-artifact@v7",
        ] {
            assert!(yaml.contains(needle), "preview workflow missing {needle}");
        }
    }

    #[test]
    fn preview_asset_mime_allows_only_images_and_videos() {
        assert_eq!(preview_asset_mime("a.PNG"), Some("image/png"));
        assert_eq!(preview_asset_mime("dir/a.jpg"), Some("image/jpeg"));
        assert_eq!(preview_asset_mime("a.jpeg"), Some("image/jpeg"));
        assert_eq!(preview_asset_mime("a.mp4"), Some("video/mp4"));
        assert_eq!(preview_asset_mime("a.mov"), Some("video/quicktime"));
        assert_eq!(preview_asset_mime("a.exe"), None);
        assert_eq!(preview_asset_mime("build.log"), None);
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
