// SPDX-License-Identifier: AGPL-3.0-only
use std::collections::VecDeque;
use std::process::Stdio;
use std::sync::Arc;
use std::time::Duration;

use dashmap::DashMap;
use tauri::{AppHandle, Emitter, Manager};
use tokio::io::{AsyncRead, AsyncReadExt};
use tokio::process::Command;
use tokio::sync::mpsc;
use tokio::time::MissedTickBehavior;
use uuid::Uuid;

use std::path::{Path, PathBuf};

use crate::commands::wsl::{
    decode_wsl_output, resolve_usbipd_path, validate_busid, windows_to_wsl_path, WslState,
};
use crate::models::{
    AppError, LocalBuildArtifact, RunExitEvent, RunKind, RunLogEvent, StartRunRequest,
    StartRunResponse, StreamKind,
};
use crate::services::db::{now_unix_secs, Database};

/// Windows creation flag to avoid flashing a console window.
#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

/// Maximum number of lines to buffer per stream before flushing an event.
const BATCH_MAX_LINES: usize = 50;

/// Maximum time to wait before flushing buffered lines.
const BATCH_FLUSH_INTERVAL: Duration = Duration::from_millis(50);

/// Shell preamble so in-WSL run scripts find swiftly's Swift and ~/.local/bin/xtool.
const WSL_ENV_PREAMBLE: &str =
    "[ -f \"$HOME/.local/share/swiftly/env.sh\" ] && . \"$HOME/.local/share/swiftly/env.sh\"; export PATH=\"$HOME/.local/bin:$PATH\"; ";

const APT_PREREQS_SCRIPT: &str = "set -e && apt-get update && apt-get -o DPkg::Lock::Timeout=60 install -y binutils ca-certificates curl git gnupg2 jq libc6-dev libcurl4-openssl-dev libedit2 libgcc-13-dev libncurses-dev libpython3-dev libsqlite3-0 libstdc++-13-dev libxml2-dev libz3-dev pkg-config tar tzdata unzip zip zlib1g-dev";

/// swiftly installer script: pinned version + SHA-256 verified to a temp
/// file before anything is extracted or executed (pins.rs, review H3).
fn swiftly_install_script() -> String {
    format!(
        r###"set -e && echo "[1/3] Downloading swiftly {version} (official Swift installer)..." && TMP_DIR=$(mktemp -d) && cd "$TMP_DIR" && ARCH=$(uname -m) && case "$ARCH" in x86_64) EXPECTED="{sha_x86}";; aarch64) EXPECTED="{sha_arm}";; *) echo "WSWIFT_UNSUPPORTED_ARCH: $ARCH"; exit 1;; esac && curl -fsSL --proto '=https' "https://download.swift.org/swiftly/linux/swiftly-{version}-$ARCH.tar.gz" -o swiftly.tar.gz && ACTUAL=$(sha256sum swiftly.tar.gz | awk '{{print $1}}') && if [ "$ACTUAL" != "$EXPECTED" ]; then echo "WSWIFT_CHECKSUM_MISMATCH: swiftly tarball sha256 $ACTUAL != expected $EXPECTED"; exit 1; fi && tar -zxf swiftly.tar.gz && echo "[2/3] Initializing swiftly..." && ./swiftly init --quiet-shell-followup -y && ENV_LINE='[ -f "$HOME/.local/share/swiftly/env.sh" ] && . "$HOME/.local/share/swiftly/env.sh"' && (grep -qF "swiftly/env.sh" "$HOME/.profile" 2>/dev/null || printf '\n%s\n' "$ENV_LINE" >> "$HOME/.profile") && (grep -qF "swiftly/env.sh" "$HOME/.bashrc" 2>/dev/null || printf '\n%s\n' "$ENV_LINE" >> "$HOME/.bashrc") && . "$HOME/.local/share/swiftly/env.sh" && echo "[3/3] Downloading & installing Swift 6.4 (~1 GB, please wait)..." && swiftly install --use 6.4 && swift --version && rm -rf "$TMP_DIR""###,
        version = crate::services::pins::SWIFTLY_VERSION,
        sha_x86 = crate::services::pins::SWIFTLY_SHA256_X86_64,
        sha_arm = crate::services::pins::SWIFTLY_SHA256_AARCH64,
    )
}

/// xtool installer script: pinned version + SHA-256 verified on a `.part`
/// temp file before it is moved into place and made executable (pins.rs).
fn xtool_install_script() -> String {
    format!(
        r###"set -e && echo "[1/2] Downloading xtool {version} AppImage..." && mkdir -p "$HOME/.local/bin" && ARCH=$(uname -m) && case "$ARCH" in x86_64) EXPECTED="{sha_x86}";; aarch64) EXPECTED="{sha_arm}";; *) echo "WSWIFT_UNSUPPORTED_ARCH: $ARCH"; exit 1;; esac && curl -fsSL --proto '=https' "https://github.com/xtool-org/xtool/releases/download/{version}/xtool-$ARCH.AppImage" -o "$HOME/.local/bin/xtool.AppImage.part" && ACTUAL=$(sha256sum "$HOME/.local/bin/xtool.AppImage.part" | awk '{{print $1}}') && if [ "$ACTUAL" != "$EXPECTED" ]; then echo "WSWIFT_CHECKSUM_MISMATCH: xtool AppImage sha256 $ACTUAL != expected $EXPECTED"; rm -f "$HOME/.local/bin/xtool.AppImage.part"; exit 1; fi && mv "$HOME/.local/bin/xtool.AppImage.part" "$HOME/.local/bin/xtool.AppImage" && chmod +x "$HOME/.local/bin/xtool.AppImage" && echo "[2/2] Creating FUSE-free wrapper at ~/.local/bin/xtool..." && printf '#!/usr/bin/env bash\nexec "$HOME/.local/bin/xtool.AppImage" --appimage-extract-and-run "$@"\n' > "$HOME/.local/bin/xtool" && chmod +x "$HOME/.local/bin/xtool" && PATH_LINE='export PATH="$HOME/.local/bin:$PATH"' && (grep -qF "$PATH_LINE" "$HOME/.profile" 2>/dev/null || printf '\n%s\n' "$PATH_LINE" >> "$HOME/.profile") && export PATH="$HOME/.local/bin:$PATH" && xtool --version"###,
        version = crate::services::pins::XTOOL_VERSION,
        sha_x86 = crate::services::pins::XTOOL_SHA256_X86_64,
        sha_arm = crate::services::pins::XTOOL_SHA256_AARCH64,
    )
}

const USBMUXD_INSTALL_SCRIPT: &str =
    "apt-get update && apt-get -o DPkg::Lock::Timeout=60 install -y usbmuxd libimobiledevice-utils curl";

/// A fully-resolved process to spawn, built by Rust from a [`RunKind`].
#[derive(Debug, Clone)]
pub struct BuiltRunSpec {
    pub program: String,
    pub args: Vec<String>,
    pub cwd: Option<PathBuf>,
    pub label: String,
}

/// Settings-derived context the run builder needs (target distro/user),
/// plus the resolved project root for project-scoped kinds.
#[derive(Debug, Clone, Default)]
pub struct RunContext {
    pub distro: Option<String>,
    pub user: Option<String>,
    pub project_root: Option<String>,
}

fn require_project_root(ctx: &RunContext) -> Result<&str, AppError> {
    ctx.project_root
        .as_deref()
        .map(str::trim)
        .filter(|p| !p.is_empty())
        .ok_or_else(|| {
            AppError::new(
                "PROJECT_NOT_FOUND",
                "That project is no longer registered in WSwift.",
            )
        })
}

fn require_distro(ctx: &RunContext) -> Result<String, AppError> {
    ctx.distro
        .as_deref()
        .map(str::trim)
        .filter(|d| !d.is_empty())
        .map(str::to_string)
        .ok_or_else(|| {
            AppError::new(
                "NEEDS_UBUNTU",
                "Install and configure Ubuntu-24.04 in the Setup Wizard first.",
            )
        })
}

fn wsl_user_args(ctx: &RunContext, distro: &str, root: bool) -> Vec<String> {
    let mut args = vec!["-d".to_string(), distro.to_string()];
    if root {
        args.push("-u".into());
        args.push("root".into());
    } else if let Some(user) = ctx.user.as_deref().map(str::trim).filter(|u| !u.is_empty()) {
        args.push("-u".into());
        args.push(user.to_string());
    }
    args
}

fn wsl_bash_args(ctx: &RunContext, distro: &str, root: bool, script: &str) -> Vec<String> {
    let mut args = wsl_user_args(ctx, distro, root);
    args.extend_from_slice(&["-e".into(), "bash".into(), "-lc".into(), script.to_string()]);
    args
}

/// Builds the exact program/argv for a structured run kind. This is the
/// *only* place run argv is constructed — the frontend cannot inject
/// arbitrary arguments, programs, or working directories (H1 fix).
pub fn build_run_spec(kind: &RunKind, ctx: &RunContext) -> Result<BuiltRunSpec, AppError> {
    let spec = |program: &str, args: Vec<String>, label: String| BuiltRunSpec {
        program: program.to_string(),
        args,
        cwd: None,
        label,
    };
    Ok(match kind {
        RunKind::WslInstallUbuntu => spec(
            "wsl",
            ["--install", "-d", "Ubuntu-24.04", "--no-launch"]
                .iter()
                .map(|s| s.to_string())
                .collect(),
            "wsl --install Ubuntu-24.04 --no-launch".into(),
        ),
        RunKind::WslUpdate => spec("wsl", vec!["--update".into()], "wsl --update".into()),
        RunKind::WingetInstallUsbipd => spec(
            "winget",
            ["install", "--exact", "dorssel.usbipd-win"]
                .iter()
                .map(|s| s.to_string())
                .collect(),
            "winget install usbipd-win".into(),
        ),
        RunKind::UsbipdBind { busid } => {
            let busid = validate_busid(busid)?;
            spec(
                &resolve_usbipd_path(),
                vec!["bind".into(), "--busid".into(), busid.clone()],
                format!("usbipd bind {busid}"),
            )
        }
        RunKind::UsbipdAttach { busid } => {
            let busid = validate_busid(busid)?;
            spec(
                &resolve_usbipd_path(),
                vec![
                    "attach".into(),
                    "--wsl".into(),
                    "--busid".into(),
                    busid.clone(),
                ],
                format!("usbipd attach {busid}"),
            )
        }
        RunKind::SwiftBuild { .. } => spec("swift", vec!["build".into()], "swift build".into()),
        RunKind::SwiftRun { .. } => spec("swift", vec!["run".into()], "swift run".into()),
        RunKind::XtoolBuild { .. } => {
            // Documented command (xtool dev build --help):
            //   xtool dev build [--configuration] [--sign] [--ipa] [--triple]
            // Unsigned IPA needs no Apple ID; output is <project>/xtool/<App>.ipa.
            let distro = require_distro(ctx)?;
            let project_root = require_project_root(ctx)?;
            let wsl_root = windows_to_wsl_path(project_root)?;
            let script = format!("{WSL_ENV_PREAMBLE}cd \"$1\" && xtool dev build --ipa");
            let mut args = wsl_bash_args(ctx, &distro, false, &script);
            args.push("--".into());
            args.push(wsl_root);
            spec("wsl", args, "xtool dev build --ipa".into())
        }
        RunKind::WslAptPrereqs => {
            let distro = require_distro(ctx)?;
            let script = format!("{WSL_ENV_PREAMBLE}{APT_PREREQS_SCRIPT}");
            spec(
                "wsl",
                wsl_bash_args(ctx, &distro, true, &script),
                format!("apt prereqs ({distro})"),
            )
        }
        RunKind::WslInstallUsbmuxd => {
            let distro = require_distro(ctx)?;
            let script = format!("{WSL_ENV_PREAMBLE}{USBMUXD_INSTALL_SCRIPT}");
            spec(
                "wsl",
                wsl_bash_args(ctx, &distro, true, &script),
                format!("install usbmuxd ({distro})"),
            )
        }
        RunKind::InstallSwiftly => {
            let distro = require_distro(ctx)?;
            let script = format!("{WSL_ENV_PREAMBLE}{}", swiftly_install_script());
            spec(
                "wsl",
                wsl_bash_args(ctx, &distro, false, &script),
                format!("swiftly install 6.4 ({distro})"),
            )
        }
        RunKind::InstallXtool => {
            let distro = require_distro(ctx)?;
            let script = format!("{WSL_ENV_PREAMBLE}{}", xtool_install_script());
            spec(
                "wsl",
                wsl_bash_args(ctx, &distro, false, &script),
                format!("install xtool ({distro})"),
            )
        }
        RunKind::XtoolSdkInstall { xip_path } => {
            let distro = require_distro(ctx)?;
            if xip_path.trim().is_empty() {
                return Err(AppError::new(
                    "INVALID_PATH",
                    "Choose a downloaded Xcode.xip file first.",
                ));
            }
            let wsl_path = windows_to_wsl_path(xip_path)?;
            let script = format!("{WSL_ENV_PREAMBLE}xtool sdk install \"$1\"");
            let mut args = wsl_bash_args(ctx, &distro, false, &script);
            args.push("--".into());
            args.push(wsl_path);
            spec("wsl", args, format!("xtool sdk install ({distro})"))
        }
        #[cfg(debug_assertions)]
        RunKind::DevPing => spec(
            "ping",
            ["-n", "5", "127.0.0.1"]
                .iter()
                .map(|s| s.to_string())
                .collect(),
            "ping 127.0.0.1".into(),
        ),
    })
}

/// Resolves the working directory for project-scoped kinds (SwiftBuild/
/// SwiftRun) from the registered project — the only cwd a run can have,
/// so a run can never execute inside an arbitrary folder.
pub fn resolve_project_cwd(db: &Database, project_id: &str) -> Result<PathBuf, AppError> {
    let project = db.get_project(project_id)?.ok_or_else(|| {
        AppError::new(
            "PROJECT_NOT_FOUND",
            "That project is no longer registered in WSwift.",
        )
    })?;
    crate::services::paths::canonical_clean(Path::new(&project.path)).map_err(|err| {
        AppError::new("INVALID_PROJECT_ROOT", "Project folder no longer exists.")
            .with_raw(err.to_string())
    })
}

/// Event names emitted to the frontend.
pub const EVENT_RUN_LOG: &str = "run:log";
pub const EVENT_RUN_EXIT: &str = "run:exit";
/// Emitted after a successful local iOS build once the IPA has been
/// copied into `<project>/build/local/`.
pub const EVENT_LOCAL_BUILD_ARTIFACT: &str = "local-build:artifact";

/// Copies xtool's `.ipa` output from `<project>/xtool/` into
/// `<project>/build/local/` after a successful local iOS build.
/// Returns the destination folder and the copied file paths.
pub fn collect_xtool_artifacts(
    project_root: &Path,
) -> Result<(std::path::PathBuf, Vec<String>), AppError> {
    let source = project_root.join("xtool");
    let dest = project_root.join("build").join("local");
    let entries = std::fs::read_dir(&source).map_err(|err| {
        AppError::new(
            "NO_LOCAL_ARTIFACT",
            "xtool finished but its output folder (<project>\\xtool) was not found.",
        )
        .with_raw(err.to_string())
    })?;

    std::fs::create_dir_all(&dest).map_err(|err| {
        AppError::new("WRITE_FAILED", "Could not create <project>\\build\\local.")
            .with_raw(err.to_string())
    })?;

    let mut copied = Vec::new();
    for entry in entries.flatten() {
        let path = entry.path();
        let is_ipa = path
            .extension()
            .map(|ext| ext.eq_ignore_ascii_case("ipa"))
            .unwrap_or(false);
        if !path.is_file() || !is_ipa {
            continue;
        }
        let target = dest.join(entry.file_name());
        std::fs::copy(&path, &target).map_err(|err| {
            AppError::new("WRITE_FAILED", "Could not copy the IPA into build\\local.")
                .with_raw(err.to_string())
        })?;
        copied.push(crate::services::paths::clean_path_str(
            &target.to_string_lossy(),
        ));
    }

    if copied.is_empty() {
        return Err(AppError::new(
            "NO_LOCAL_ARTIFACT",
            "xtool finished but no .ipa was found in <project>\\xtool.",
        ));
    }
    Ok((dest, copied))
}

#[derive(Debug, Clone)]
struct ActiveRun {
    pid: Option<u32>,
}

#[derive(Debug)]
struct StreamLine {
    stream: StreamKind,
    line: String,
}

/// Incremental byte-to-line decoder that supports:
/// - UTF-16LE (for `wsl.exe`) with BOM or NUL-byte detection, preserving odd-byte boundaries across reads.
/// - Plain UTF-8 for other commands (and UTF-8 fallback when `wsl` emits UTF-8 text).
/// - Splitting lines on `\r\n`, `\n`, or `\r` so progress updates stream immediately.
// Maximum retained lines forwarded per run; further lines are dropped
// (with a one-time truncation notice) so a noisy run cannot grow memory
// without bound. Mirrored by the frontend cap in `useRun` (M5 fix).
pub const MAX_LOG_LINES_PER_RUN: usize = 5000;

/// Maximum characters in a single decoded line; longer lines are flushed
/// in capped pieces instead of buffering one endless line (M5 fix).
pub const MAX_LINE_CHARS: usize = 16_384;

/// Lines persisted per run in the runs table (Phase 6d quick win 1):
/// the last 2000 lines, redacted, so past runs opened from Build history
/// show their log instead of "No detailed log was saved".
pub const MAX_PERSISTED_LOG_LINES: usize = 2000;

pub fn push_log_line(buf: &mut VecDeque<String>, line: String) {
    if buf.len() >= MAX_PERSISTED_LOG_LINES {
        buf.pop_front();
    }
    buf.push_back(line);
}

#[derive(Debug)]
pub struct StreamLineDecoder {
    is_wsl: bool,
    mode: Option<bool>, // Some(true) = UTF-16LE, Some(false) = UTF-8
    pending_bytes: Vec<u8>,
    pending_text: String,
    pending_chars: usize,
    saw_cr: bool,
}

impl StreamLineDecoder {
    pub fn new(is_wsl: bool) -> Self {
        Self {
            is_wsl,
            mode: if is_wsl { None } else { Some(false) },
            pending_bytes: Vec::new(),
            pending_text: String::new(),
            pending_chars: 0,
            saw_cr: false,
        }
    }

    /// Feeds a raw byte chunk and returns all completed lines.
    pub fn push_bytes(&mut self, chunk: &[u8]) -> Vec<String> {
        if chunk.is_empty() {
            return Vec::new();
        }

        self.pending_bytes.extend_from_slice(chunk);

        if self.mode.is_none() {
            // Wait for at least 2 bytes when possible so BOM / UTF-16LE NUL is reliably detected.
            if self.pending_bytes.len() < 2 {
                return Vec::new();
            }
            let is_utf16le =
                self.pending_bytes.starts_with(&[0xFF, 0xFE]) || self.pending_bytes.contains(&0);
            self.mode = Some(is_utf16le);
        }

        let decoded = if self.mode == Some(true) {
            let even_len = self.pending_bytes.len() & !1;
            if even_len == 0 {
                return Vec::new();
            }
            let slice: Vec<u8> = self.pending_bytes.drain(..even_len).collect();
            decode_wsl_output(&slice)
        } else {
            let bytes = std::mem::take(&mut self.pending_bytes);
            String::from_utf8_lossy(&bytes).into_owned()
        };

        self.push_text(&decoded)
    }

    /// Flushes any remaining bytes and partial line at EOF.
    pub fn finish(&mut self) -> Vec<String> {
        let mut lines = Vec::new();

        if !self.pending_bytes.is_empty() {
            let bytes = std::mem::take(&mut self.pending_bytes);
            let decoded = if self.is_wsl {
                decode_wsl_output(&bytes)
            } else {
                String::from_utf8_lossy(&bytes).into_owned()
            };
            lines.extend(self.push_text(&decoded));
        }

        if !self.pending_text.is_empty() {
            lines.push(std::mem::take(&mut self.pending_text));
        }
        self.saw_cr = false;

        lines
    }

    fn push_text(&mut self, text: &str) -> Vec<String> {
        let mut lines = Vec::new();

        for ch in text.chars() {
            if ch == '\0' {
                continue;
            }
            if ch == '\r' {
                lines.push(std::mem::take(&mut self.pending_text));
                self.pending_chars = 0;
                self.saw_cr = true;
            } else if ch == '\n' {
                if self.saw_cr {
                    // Collapse CRLF into a single line break.
                    self.saw_cr = false;
                    continue;
                }
                lines.push(std::mem::take(&mut self.pending_text));
                self.pending_chars = 0;
            } else {
                self.saw_cr = false;
                self.pending_text.push(ch);
                self.pending_chars += 1;
                if self.pending_chars >= MAX_LINE_CHARS {
                    // Flush an over-long line in capped pieces rather than
                    // buffering it without bound.
                    lines.push(std::mem::take(&mut self.pending_text));
                    self.pending_chars = 0;
                }
            }
        }

        lines
    }
}

async fn pump_stream<R: AsyncRead + Unpin>(
    mut reader: R,
    stream: StreamKind,
    is_wsl: bool,
    tx: mpsc::Sender<StreamLine>,
) {
    let mut decoder = StreamLineDecoder::new(is_wsl);
    let mut buf = [0u8; 4096];

    loop {
        match reader.read(&mut buf).await {
            Ok(0) => break,
            Ok(n) => {
                for line in decoder.push_bytes(&buf[..n]) {
                    if tx.send(StreamLine { stream, line }).await.is_err() {
                        return;
                    }
                }
            }
            Err(_) => break,
        }
    }

    for line in decoder.finish() {
        if tx.send(StreamLine { stream, line }).await.is_err() {
            return;
        }
    }
}

#[derive(Clone, Default)]
pub struct ProcessRunner {
    active_runs: Arc<DashMap<String, ActiveRun>>,
    /// Last ≤2000 log lines per in-flight run, persisted (redacted) to the
    /// runs table when the run exits so Build history can reopen them.
    log_buffers: Arc<DashMap<String, VecDeque<String>>>,
}

impl ProcessRunner {
    pub fn new() -> Self {
        Self {
            active_runs: Arc::new(DashMap::new()),
            log_buffers: Arc::new(DashMap::new()),
        }
    }

    pub async fn start_run(
        &self,
        app: AppHandle,
        db: &Database,
        wsl_state: &WslState,
        request: StartRunRequest,
    ) -> Result<StartRunResponse, AppError> {
        // Project-scoped kinds are resolved from the registry *before*
        // building the spec: their root is the only cwd (and the only
        // WSL path) a frontend-initiated run can ever touch.
        let project_id_for_kind = match &request.kind {
            RunKind::SwiftBuild { project_id }
            | RunKind::SwiftRun { project_id }
            | RunKind::XtoolBuild { project_id } => Some(project_id.clone()),
            _ => None,
        };
        let resolved_project_root = match &project_id_for_kind {
            Some(project_id) => Some(resolve_project_cwd(db, project_id)?),
            None => None,
        };

        let ctx = RunContext {
            distro: wsl_state.get_target(),
            user: wsl_state.get_user(),
            project_root: resolved_project_root
                .as_ref()
                .map(|p| p.to_string_lossy().into_owned()),
        };
        let mut spec = build_run_spec(&request.kind, &ctx)?;
        let program = spec.program.clone();
        let is_wsl = program == "wsl";
        let run_id = Uuid::new_v4().to_string();
        let label = spec.label.clone();

        // Swift toolchain kinds run *in* the project folder; xtool handles
        // its own cd inside the script (still only to the same root).
        if matches!(
            request.kind,
            RunKind::SwiftBuild { .. } | RunKind::SwiftRun { .. }
        ) {
            spec.cwd = resolved_project_root.clone();
        }

        // Record the run in history up-front (the frontend's matching
        // record call is idempotent) so its log can be attached on exit
        // even for very short-lived runs.
        let history_project_id = request.project_id.clone().or(project_id_for_kind);
        // For a local iOS build, remember the project root so the waiter can
        // collect the produced IPA after a successful exit.
        let artifact_ctx: Option<(PathBuf, Option<String>)> =
            match (&request.kind, &resolved_project_root) {
                (RunKind::XtoolBuild { .. }, Some(root)) => {
                    Some((root.clone(), history_project_id.clone()))
                }
                _ => None,
            };
        let _ = db.insert_run(
            &run_id,
            history_project_id.as_deref(),
            request.history_kind.as_deref().unwrap_or("run"),
            &label,
            now_unix_secs(),
        );

        let executable_path = resolve_executable_path(&program);
        let mut cmd = Command::new(&executable_path);
        cmd.args(&spec.args)
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .stdin(Stdio::null())
            .kill_on_drop(true);

        if let Some(cwd) = &spec.cwd {
            cmd.current_dir(cwd);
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
        self.log_buffers.insert(run_id.clone(), VecDeque::new());

        let stdout = child.stdout.take();
        let stderr = child.stderr.take();

        let (tx, rx) = mpsc::channel::<StreamLine>(256);

        let stdout_task = stdout.map(|out| {
            let tx = tx.clone();
            tokio::spawn(pump_stream(out, StreamKind::Stdout, is_wsl, tx))
        });

        let stderr_task = stderr.map(|err_stream| {
            let tx = tx.clone();
            tokio::spawn(pump_stream(err_stream, StreamKind::Stderr, is_wsl, tx))
        });

        drop(tx);

        let batcher_app = app.clone();
        let batcher_run_id = run_id.clone();
        let log_buffers = Arc::clone(&self.log_buffers);
        let batcher_task = tokio::spawn(run_batcher(
            batcher_app,
            batcher_run_id,
            rx,
            Arc::clone(&log_buffers),
        ));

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

            // Persist the captured log (redacted) before emitting exit, so
            // the frontend's finish call (log_text = COALESCE) keeps it.
            if let Some((_, buf)) = log_buffers.remove(&waiter_run_id) {
                if !buf.is_empty() {
                    if let Some(db) = app.try_state::<Database>() {
                        let joined: Vec<String> = buf.into_iter().collect();
                        let joined = joined.join("\n");
                        let token = crate::commands::github::peek_github_token();
                        let redacted = crate::commands::github::redact_secrets(
                            &joined,
                            token.as_deref(),
                            None,
                        );
                        let _ = db.set_run_log_text(&waiter_run_id, &redacted);
                    }
                }
            }

            active_runs.remove(&waiter_run_id);

            let code = status.ok().and_then(|exit| exit.code());
            let _ = app.emit(
                EVENT_RUN_EXIT,
                RunExitEvent {
                    run_id: waiter_run_id.clone(),
                    code,
                },
            );

            // Local iOS build succeeded: copy the IPA into build\local and
            // tell the UI (toast with "Open folder").
            if let Some((root, project_id)) = artifact_ctx {
                if code == Some(0) {
                    match collect_xtool_artifacts(&root) {
                        Ok((output_dir, files)) => {
                            let _ = app.emit(
                                EVENT_LOCAL_BUILD_ARTIFACT,
                                LocalBuildArtifact {
                                    run_id: waiter_run_id,
                                    project_id,
                                    output_dir: crate::services::paths::clean_path_str(
                                        &output_dir.to_string_lossy(),
                                    ),
                                    files,
                                },
                            );
                        }
                        Err(err) => {
                            let _ = app.emit(
                                EVENT_RUN_LOG,
                                RunLogEvent {
                                    run_id: waiter_run_id,
                                    stream: StreamKind::Stderr,
                                    lines: vec![format!(
                                        "[WSwift] Could not collect the IPA: {}",
                                        err.message
                                    )],
                                },
                            );
                        }
                    }
                }
            }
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

async fn run_batcher(
    app: AppHandle,
    run_id: String,
    mut rx: mpsc::Receiver<StreamLine>,
    log_buffers: Arc<DashMap<String, VecDeque<String>>>,
) {
    let mut stdout_buf: Vec<String> = Vec::with_capacity(BATCH_MAX_LINES);
    let mut stderr_buf: Vec<String> = Vec::with_capacity(BATCH_MAX_LINES);

    let mut interval = tokio::time::interval(BATCH_FLUSH_INTERVAL);
    interval.set_missed_tick_behavior(MissedTickBehavior::Skip);

    // Forward at most MAX_LOG_LINES_PER_RUN lines, then drop (with one
    // truncation notice) so a noisy run cannot grow memory without bound.
    let mut forwarded: usize = 0;
    let mut truncation_notice_sent = false;

    loop {
        tokio::select! {
            maybe_line = rx.recv() => {
                match maybe_line {
                    Some(StreamLine { stream, line }) => {
                        // Capture for persistence (last 2000 lines, capped
                        // independently of the forwarding truncation below).
                        if let Some(mut buf) = log_buffers.get_mut(&run_id) {
                            push_log_line(&mut buf, line.clone());
                        }
                        if forwarded >= MAX_LOG_LINES_PER_RUN {
                            if !truncation_notice_sent {
                                truncation_notice_sent = true;
                                let notice = format!(
                                    "[WSwift] Log output truncated after {MAX_LOG_LINES_PER_RUN} lines."
                                );
                                match stream {
                                    StreamKind::Stdout => {
                                        stdout_buf.push(notice);
                                        flush_buffer(&app, &run_id, StreamKind::Stdout, &mut stdout_buf);
                                    }
                                    StreamKind::Stderr => {
                                        stderr_buf.push(notice);
                                        flush_buffer(&app, &run_id, StreamKind::Stderr, &mut stderr_buf);
                                    }
                                }
                            }
                            continue;
                        }
                        forwarded += 1;
                        match stream {
                            StreamKind::Stdout => {
                                stdout_buf.push(line);
                                if stdout_buf.len() >= BATCH_MAX_LINES {
                                    flush_buffer(&app, &run_id, StreamKind::Stdout, &mut stdout_buf);
                                }
                            }
                            StreamKind::Stderr => {
                                stderr_buf.push(line);
                                if stderr_buf.len() >= BATCH_MAX_LINES {
                                    flush_buffer(&app, &run_id, StreamKind::Stderr, &mut stderr_buf);
                                }
                            }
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

fn resolve_executable_path(program: &str) -> String {
    #[cfg(windows)]
    if program == "winget" {
        if let Ok(local_app_data) = std::env::var("LOCALAPPDATA") {
            let candidate = std::path::PathBuf::from(local_app_data)
                .join("Microsoft")
                .join("WindowsApps")
                .join("winget.exe");
            if candidate.exists() {
                return crate::services::paths::clean_path_str(&candidate.to_string_lossy());
            }
        }
    }
    #[cfg(windows)]
    if program == "usbipd" {
        return resolve_usbipd_path();
    }
    program.to_string()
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
    use super::{build_run_spec, resolve_project_cwd, RunContext, StreamLineDecoder};
    use crate::models::RunKind;
    use crate::services::db::Database;

    fn to_utf16le(s: &str, with_bom: bool) -> Vec<u8> {
        let mut out = Vec::new();
        if with_bom {
            out.extend_from_slice(&[0xFF, 0xFE]);
        }
        for unit in s.encode_utf16() {
            out.extend_from_slice(&unit.to_le_bytes());
        }
        out
    }

    #[test]
    fn builds_fixed_argv_for_simple_kinds() {
        let ctx = RunContext::default();
        let ubuntu = build_run_spec(&RunKind::WslInstallUbuntu, &ctx).unwrap();
        assert_eq!(ubuntu.program, "wsl");
        assert_eq!(
            ubuntu.args,
            vec!["--install", "-d", "Ubuntu-24.04", "--no-launch"]
        );
        assert!(ubuntu.cwd.is_none());

        let winget = build_run_spec(&RunKind::WingetInstallUsbipd, &ctx).unwrap();
        assert_eq!(winget.program, "winget");
        assert_eq!(
            winget.args,
            vec!["install", "--exact", "dorssel.usbipd-win"]
        );

        let upd = build_run_spec(&RunKind::WslUpdate, &ctx).unwrap();
        assert_eq!(upd.args, vec!["--update"]);
    }

    #[cfg(debug_assertions)]
    #[test]
    fn builds_dev_ping_only_in_debug() {
        let spec = build_run_spec(&RunKind::DevPing, &RunContext::default()).unwrap();
        assert_eq!(spec.program, "ping");
        assert_eq!(spec.args, vec!["-n", "5", "127.0.0.1"]);
    }

    #[test]
    fn wsl_kinds_require_a_distro_and_pass_user_as_argv() {
        // No distro configured: clear error, nothing spawned.
        let err = build_run_spec(&RunKind::InstallSwiftly, &RunContext::default()).unwrap_err();
        assert_eq!(err.code, "NEEDS_UBUNTU");

        let ctx = RunContext {
            distro: Some("Ubuntu-24.04".into()),
            user: Some("jojin".into()),
            project_root: None,
        };
        let spec = build_run_spec(&RunKind::InstallSwiftly, &ctx).unwrap();
        assert_eq!(spec.program, "wsl");
        // Distro/user are separate argv entries, never interpolated into the script.
        assert_eq!(&spec.args[0..4], ["-d", "Ubuntu-24.04", "-u", "jojin"]);
        assert_eq!(&spec.args[4..7], ["-e", "bash", "-lc"]);
        assert!(!spec.args[7].contains("Ubuntu-24.04"));
        assert!(!spec.args[7].contains("jojin"));

        // Root kinds use root explicitly.
        let apt = build_run_spec(&RunKind::WslAptPrereqs, &ctx).unwrap();
        assert_eq!(&apt.args[2..4], ["-u", "root"]);
    }

    #[test]
    fn xtool_sdk_install_converts_path_and_passes_it_as_argv() {
        let ctx = RunContext {
            distro: Some("Ubuntu-24.04".into()),
            user: None,
            project_root: None,
        };
        let kind = RunKind::XtoolSdkInstall {
            xip_path: r"\\?\C:\Users\jojin\Downloads\Xcode.xip".into(),
        };
        let spec = build_run_spec(&kind, &ctx).unwrap();
        assert_eq!(spec.args[spec.args.len() - 2], "--");
        assert_eq!(
            spec.args.last().unwrap(),
            "/mnt/c/Users/jojin/Downloads/Xcode.xip"
        );
        // Empty path rejected.
        assert!(build_run_spec(
            &RunKind::XtoolSdkInstall {
                xip_path: "  ".into()
            },
            &ctx
        )
        .is_err());
    }

    #[test]
    fn usbipd_kinds_validate_busid_strictly() {
        let ctx = RunContext::default();
        let bind = build_run_spec(
            &RunKind::UsbipdBind {
                busid: "2-4".into(),
            },
            &ctx,
        )
        .unwrap();
        assert_eq!(bind.args, vec!["bind", "--busid", "2-4"]);
        assert!(bind.program.ends_with("usbipd") || bind.program.ends_with("usbipd.exe"));

        for bad in ["", "2-4; rm -rf /", "usb", "2-4 && evil", "../1-2"] {
            assert!(
                build_run_spec(&RunKind::UsbipdBind { busid: bad.into() }, &ctx).is_err(),
                "busid {bad:?} must be rejected"
            );
            assert!(
                build_run_spec(&RunKind::UsbipdAttach { busid: bad.into() }, &ctx).is_err(),
                "busid {bad:?} must be rejected"
            );
        }
    }

    #[test]
    fn install_scripts_pin_versions_and_verify_checksums() {
        let ctx = RunContext {
            distro: Some("Ubuntu-24.04".into()),
            user: None,
            project_root: None,
        };
        let swiftly = build_run_spec(&RunKind::InstallSwiftly, &ctx).unwrap();
        let swiftly_script = &swiftly.args[swiftly.args.len() - 1];
        assert!(swiftly_script.contains(&format!(
            "swiftly-{}-",
            crate::services::pins::SWIFTLY_VERSION
        )));
        assert!(swiftly_script.contains(crate::services::pins::SWIFTLY_SHA256_X86_64));
        assert!(swiftly_script.contains(crate::services::pins::SWIFTLY_SHA256_AARCH64));
        assert!(swiftly_script.contains("sha256sum"));
        assert!(swiftly_script.contains("WSWIFT_CHECKSUM_MISMATCH"));
        assert!(!swiftly_script.contains("releases/latest"));
        assert!(!swiftly_script.contains("linux/swiftly-$(uname -m)"));

        let xtool = build_run_spec(&RunKind::InstallXtool, &ctx).unwrap();
        let xtool_script = &xtool.args[xtool.args.len() - 1];
        assert!(xtool_script.contains(&format!(
            "download/{}/xtool-",
            crate::services::pins::XTOOL_VERSION
        )));
        assert!(xtool_script.contains(crate::services::pins::XTOOL_SHA256_X86_64));
        assert!(xtool_script.contains(crate::services::pins::XTOOL_SHA256_AARCH64));
        assert!(xtool_script.contains("WSWIFT_CHECKSUM_MISMATCH"));
        assert!(xtool_script.contains(".part"));
        assert!(!xtool_script.contains("releases/latest"));
    }

    #[test]
    fn xtool_build_runs_documented_command_in_project_dir() {
        let ctx = RunContext {
            distro: Some("Ubuntu-24.04".into()),
            user: Some("jojin".into()),
            project_root: Some(r"C:\wswift-projects\HelloSwift".into()),
        };
        let spec = build_run_spec(
            &RunKind::XtoolBuild {
                project_id: "p1".into(),
            },
            &ctx,
        )
        .unwrap();
        assert_eq!(spec.program, "wsl");
        assert_eq!(&spec.args[0..4], ["-d", "Ubuntu-24.04", "-u", "jojin"]);
        assert_eq!(&spec.args[4..7], ["-e", "bash", "-lc"]);
        let script = &spec.args[7];
        assert!(script.contains("xtool dev build --ipa"), "{script}");
        assert!(script.contains("cd \"$1\""), "{script}");
        // The project path is argv (converted to WSL form), not interpolated.
        assert!(!script.contains("HelloSwift"), "{script}");
        assert_eq!(
            spec.args[spec.args.len() - 2..],
            [
                "--".to_string(),
                "/mnt/c/wswift-projects/HelloSwift".to_string()
            ]
        );

        // Missing distro / project root are clear errors.
        let no_distro = RunContext {
            project_root: ctx.project_root.clone(),
            ..RunContext::default()
        };
        assert_eq!(
            build_run_spec(
                &RunKind::XtoolBuild {
                    project_id: "p1".into()
                },
                &no_distro
            )
            .unwrap_err()
            .code,
            "NEEDS_UBUNTU"
        );
        let no_project = RunContext {
            distro: ctx.distro.clone(),
            user: ctx.user.clone(),
            project_root: None,
        };
        assert_eq!(
            build_run_spec(
                &RunKind::XtoolBuild {
                    project_id: "p1".into()
                },
                &no_project
            )
            .unwrap_err()
            .code,
            "PROJECT_NOT_FOUND"
        );
    }

    #[test]
    fn swift_kinds_have_no_cwd_until_resolved_from_registry() {
        let ctx = RunContext::default();
        let build = build_run_spec(
            &RunKind::SwiftBuild {
                project_id: "p1".into(),
            },
            &ctx,
        )
        .unwrap();
        assert_eq!(build.program, "swift");
        assert_eq!(build.args, vec!["build"]);
        assert!(build.cwd.is_none());
    }

    #[test]
    fn resolve_project_cwd_uses_registered_project_root() {
        use crate::models::{Project, ProjectKind};
        let db = Database::open_in_memory().unwrap();
        let base = std::env::temp_dir().join(format!("wswift_runner_cwd_{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&base).unwrap();
        let path_str = base.to_string_lossy().into_owned();
        db.insert_project(&Project {
            id: "p1".into(),
            name: "Demo".into(),
            path: path_str,
            kind: ProjectKind::SwiftPackage,
            created_at: 1,
            last_opened_at: 1,
            github_repo: None,
            last_cloud_run_id: None,
            last_cloud_status: None,
            last_cloud_minutes: None,
        })
        .unwrap();

        let cwd = resolve_project_cwd(&db, "p1").unwrap();
        // Compare canonical forms: TEMP may be an 8.3 short path (GH
        // runners) while canonicalize resolves the long form.
        let expected = crate::services::paths::canonical_clean(&base).unwrap();
        assert!(cwd.starts_with(&expected), "{cwd:?} not under {expected:?}");

        let err = resolve_project_cwd(&db, "no-such-project").unwrap_err();
        assert_eq!(err.code, "PROJECT_NOT_FOUND");
        let _ = std::fs::remove_dir_all(&base);
    }

    #[test]
    fn decodes_utf16le_wsl_stream_with_cr_progress_lines() {
        let sample = "Downloading: Ubuntu 24.04\r 12.0%\r 48.5%\r100.0%\r\nDone";
        let bytes = to_utf16le(sample, true);

        let mut decoder = StreamLineDecoder::new(true);
        let mut lines = Vec::new();
        // Feed in odd-sized chunks to verify UTF-16LE byte-pair alignment.
        for chunk in bytes.chunks(5) {
            lines.extend(decoder.push_bytes(chunk));
        }
        lines.extend(decoder.finish());

        assert_eq!(
            lines,
            vec![
                "Downloading: Ubuntu 24.04",
                " 12.0%",
                " 48.5%",
                "100.0%",
                "Done",
            ]
        );
    }

    #[test]
    fn caps_single_line_length_in_decoder() {
        use super::MAX_LINE_CHARS;
        let mut decoder = StreamLineDecoder::new(false);
        let huge = "a".repeat(MAX_LINE_CHARS * 2 + 10);
        let mut lines = decoder.push_bytes(huge.as_bytes());
        lines.extend(decoder.finish());
        assert!(lines.len() >= 2, "over-long line should flush in pieces");
        assert!(
            lines.iter().all(|l| l.chars().count() <= MAX_LINE_CHARS),
            "no piece may exceed the cap: {:?}",
            lines.iter().map(|l| l.len()).collect::<Vec<_>>()
        );
        assert_eq!(
            lines.iter().map(|l| l.len()).sum::<usize>(),
            MAX_LINE_CHARS * 2 + 10
        );
    }

    #[test]
    fn collects_xtool_ipa_into_build_local() {
        let base = std::env::temp_dir().join(format!("wswift_ipa_{}", uuid::Uuid::new_v4()));
        let xtool_dir = base.join("xtool");
        std::fs::create_dir_all(&xtool_dir).unwrap();
        std::fs::write(xtool_dir.join("HelloSwift.ipa"), b"ipa-bytes").unwrap();
        std::fs::write(xtool_dir.join("notes.txt"), b"ignore me").unwrap();

        let (dest, files) = super::collect_xtool_artifacts(&base).unwrap();
        assert_eq!(files.len(), 1);
        assert!(files[0].ends_with("HelloSwift.ipa"), "{files:?}");
        assert_eq!(
            std::fs::read(dest.join("HelloSwift.ipa")).unwrap(),
            b"ipa-bytes"
        );
        assert!(!dest.join("notes.txt").exists());

        // No .ipa at all -> clear error, nothing silently succeeds.
        std::fs::remove_file(xtool_dir.join("HelloSwift.ipa")).unwrap();
        let err = super::collect_xtool_artifacts(&base).unwrap_err();
        assert_eq!(err.code, "NO_LOCAL_ARTIFACT");

        // Missing xtool folder -> clear error too.
        std::fs::remove_dir_all(&xtool_dir).unwrap();
        let err2 = super::collect_xtool_artifacts(&base).unwrap_err();
        assert_eq!(err2.code, "NO_LOCAL_ARTIFACT");

        let _ = std::fs::remove_dir_all(&base);
    }

    #[test]
    fn persisted_log_buffer_keeps_last_2000_lines() {
        use super::{push_log_line, MAX_PERSISTED_LOG_LINES};
        use std::collections::VecDeque;
        let mut buf: VecDeque<String> = VecDeque::new();
        for i in 0..(MAX_PERSISTED_LOG_LINES + 25) {
            push_log_line(&mut buf, format!("line-{i}"));
        }
        assert_eq!(buf.len(), MAX_PERSISTED_LOG_LINES);
        assert_eq!(buf.front().unwrap(), "line-25");
        assert_eq!(
            buf.back().unwrap(),
            &format!("line-{}", MAX_PERSISTED_LOG_LINES + 24)
        );
    }

    #[test]
    fn splits_utf8_stream_on_cr_and_crlf() {
        let mut decoder = StreamLineDecoder::new(false);
        let mut lines = decoder.push_bytes(b"Step 1\rStep 2\r\nStep 3\n");
        lines.extend(decoder.push_bytes(b"Tail"));
        lines.extend(decoder.finish());

        assert_eq!(lines, vec!["Step 1", "Step 2", "Step 3", "Tail"]);
    }
}
