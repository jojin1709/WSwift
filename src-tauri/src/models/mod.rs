// SPDX-License-Identifier: AGPL-3.0-only
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AppError {
    pub code: String,
    pub message: String,
    pub raw: Option<String>,
    pub steps: Vec<String>,
}

impl AppError {
    pub fn new(code: impl Into<String>, message: impl Into<String>) -> Self {
        Self {
            code: code.into(),
            message: message.into(),
            raw: None,
            steps: Vec::new(),
        }
    }

    pub fn with_raw(mut self, raw: impl Into<String>) -> Self {
        self.raw = Some(raw.into());
        self
    }

    pub fn with_steps(mut self, steps: Vec<String>) -> Self {
        self.steps = steps;
        self
    }
}

/// Plain-English translation of an [`AppError`] for the "Fix it" panel:
/// short title, what happened, numbered fix steps, plus the original raw
/// output (kept behind a "Show raw" toggle in the UI).
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TranslatedError {
    pub code: String,
    pub title: String,
    pub cause: String,
    pub steps: Vec<String>,
    pub raw: Option<String>,
}

/// User-facing settings aggregate returned to the Settings page.
/// Persisted individually in the SQLite settings table.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppSettings {
    pub wsl_distro: Option<String>,
    pub wsl_user: Option<String>,
    pub default_parent_dir: String,
    pub editor_font_size: i64,
    pub editor_word_wrap: bool,
    pub reduce_motion: bool,
    pub wizard_completed: bool,
    pub setup_banner_dismissed: bool,
    /// Public OAuth App client ID for GitHub device-flow login.
    pub github_oauth_client_id: Option<String>,
    /// Windows notification when a build finishes while the window is
    /// not focused (defaults to on when never set).
    pub notify_build_finished: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppInfo {
    pub name: String,
    pub version: String,
    pub author: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum StreamKind {
    Stdout,
    Stderr,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RunLogEvent {
    pub run_id: String,
    pub stream: StreamKind,
    pub lines: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RunExitEvent {
    pub run_id: String,
    pub code: Option<i32>,
}

/// Structured run kinds: the frontend sends only a kind plus validated
/// parameters (busid, project id, an xip path picked via dialog); Rust
/// builds the program and argv itself. There is deliberately **no**
/// free-form program/args/cwd surface anymore (security review H1).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum RunKind {
    WslInstallUbuntu,
    WslUpdate,
    WslAptPrereqs,
    WslInstallUsbmuxd,
    InstallSwiftly,
    InstallXtool,
    XtoolSdkInstall {
        xip_path: String,
    },
    UsbipdBind {
        busid: String,
    },
    UsbipdAttach {
        busid: String,
    },
    WingetInstallUsbipd,
    SwiftBuild {
        project_id: String,
    },
    SwiftRun {
        project_id: String,
    },
    /// Local iOS build: `xtool dev build --ipa` inside the project folder
    /// in WSL (unsigned IPA at `<project>/xtool/<App>.ipa`).
    XtoolBuild {
        project_id: String,
    },
    /// Diagnostic ping — debug builds only (absent in release).
    #[cfg(debug_assertions)]
    DevPing,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StartRunRequest {
    pub kind: RunKind,
    pub project_id: Option<String>,
    pub history_kind: Option<String>,
}

/// One persisted row of run history (Build page). Duration is derived
/// from `ended_at - started_at` when the run has finished.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RunHistoryEntry {
    pub id: String,
    pub project_id: Option<String>,
    pub kind: String,
    pub label: String,
    pub status: String,
    pub exit_code: Option<i32>,
    pub started_at: i64,
    pub ended_at: Option<i64>,
    pub duration_secs: Option<i64>,
    pub url: Option<String>,
    pub log_text: Option<String>,
}

/// Metadata saved as `preview.json` next to each preview's files, so the
/// Preview page can show the commit and time per preview.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PreviewMetadata {
    pub run_id: i64,
    pub artifact_name: String,
    pub commit_sha: Option<String>,
    pub created_at: Option<String>,
    pub downloaded_at: i64,
    pub html_url: Option<String>,
}

/// Cloud Preview artifacts extracted into
/// `<project>/build/preview/run-<id>`: screenshots/videos are classified
/// for in-app display and the metadata is echoed back.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PreviewArtifactResult {
    pub artifact_name: String,
    pub output_dir: String,
    pub screenshots: Vec<String>,
    pub videos: Vec<String>,
    pub files: Vec<String>,
    pub metadata: PreviewMetadata,
}

/// Event payload after a successful local iOS build: where the IPA was
/// copied (`<project>/build/local/`) so the UI can toast "Open folder".
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalBuildArtifact {
    pub run_id: String,
    pub project_id: Option<String>,
    pub output_dir: String,
    pub files: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RecordRunRequest {
    pub id: String,
    pub project_id: Option<String>,
    pub kind: String,
    pub label: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FinishRunRequest {
    pub id: String,
    pub status: String,
    pub exit_code: Option<i32>,
    pub url: Option<String>,
    pub log_text: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StartRunResponse {
    pub run_id: String,
    pub label: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum DoctorStatus {
    Ok,
    Warn,
    Missing,
    Error,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum DoctorFixAction {
    OpenInstallGuide { url: String, label: String },
    RunWslInstall,
    RunWslUpdate,
    RunWslSwiftInstall,
    RunUsbmuxdInstall,
    RunXtoolInstall,
    OpenXcodeDownload,
    SelectXcodeXip,
    BindUsbip,
    ConfigureGithubToken,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DoctorCheckResult {
    pub id: String,
    pub title: String,
    pub status: DoctorStatus,
    pub detail: String,
    pub fix_action: Option<DoctorFixAction>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UsbipDevice {
    pub busid: String,
    pub vid_pid: String,
    pub device: String,
    pub state: String,
    pub is_apple: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum ProjectKind {
    IosXtool,
    SwiftPackage,
}

impl ProjectKind {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::IosXtool => "ios-xtool",
            Self::SwiftPackage => "swift-package",
        }
    }

    pub fn from_db(value: &str) -> Self {
        match value {
            "ios-xtool" => Self::IosXtool,
            _ => Self::SwiftPackage,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Project {
    pub id: String,
    pub name: String,
    pub path: String,
    pub kind: ProjectKind,
    pub created_at: i64,
    pub last_opened_at: i64,
    pub github_repo: Option<String>,
    pub last_cloud_run_id: Option<i64>,
    pub last_cloud_status: Option<String>,
    pub last_cloud_minutes: Option<i64>,
}

/// GitHub OAuth device-flow start response (shown to the user, then polled).
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DeviceFlowStart {
    pub device_code: String,
    pub user_code: String,
    pub verification_uri: String,
    pub expires_in: i64,
    pub interval: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GitHubAuthStatus {
    pub authenticated: bool,
    pub login: Option<String>,
    pub id: Option<i64>,
    pub avatar_url: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CloudStepStatus {
    pub name: String,
    pub status: String,
    pub conclusion: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CloudRunStatus {
    pub run_id: i64,
    pub status: String,
    pub conclusion: Option<String>,
    pub html_url: String,
    pub estimated_macos_minutes: i64,
    pub steps: Vec<CloudStepStatus>,
    /// Commit the run built (shown on the Preview page).
    pub head_sha: Option<String>,
    /// When GitHub created the run (RFC 3339).
    pub created_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CloudArtifactResult {
    pub artifact_name: String,
    pub output_dir: String,
    pub extracted_files: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateProjectRequest {
    pub name: String,
    pub parent_dir: String,
    pub template: ProjectKind,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectFileEvent {
    pub project_id: String,
    pub path: String,
    pub kind: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectFileEntry {
    pub name: String,
    pub relative_path: String,
    pub path: String,
}
