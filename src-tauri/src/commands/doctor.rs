// SPDX-License-Identifier: AGPL-3.0-only
//! Environment Doctor checks (parallel, 8s timeout, never throw).

use std::path::PathBuf;
use std::process::Stdio;
use std::time::Duration;

use tauri::State;
use tokio::process::Command;
use tokio::time::timeout;

use crate::commands::wsl::{
    decode_wsl_output, parse_wsl_distro_list, parse_wsl_version, pick_usable_distro,
    resolve_usbipd_path, WslState,
};
use crate::models::{AppError, DoctorCheckResult, DoctorFixAction, DoctorStatus};
use crate::services::db::{Database, SETTING_WSL_DISTRO};

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

const CHECK_TIMEOUT: Duration = Duration::from_secs(8);

/// Shell preamble so every in-WSL check finds swiftly's Swift toolchain and ~/.local/bin/xtool.
const WSL_ENV_PREAMBLE: &str =
    "[ -f \"$HOME/.local/share/swiftly/env.sh\" ] && . \"$HOME/.local/share/swiftly/env.sh\"; export PATH=\"$HOME/.local/bin:$PATH\"; ";

#[derive(Debug)]
enum CmdOutcome {
    Finished {
        success: bool,
        stdout: Vec<u8>,
        stderr: Vec<u8>,
    },
    TimedOut,
    NotFound,
    Failed(String),
}

async fn kill_process_tree(pid: u32) {
    #[cfg(windows)]
    {
        let _ = Command::new("taskkill")
            .args(["/T", "/F", "/PID", &pid.to_string()])
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .stdin(Stdio::null())
            .creation_flags(CREATE_NO_WINDOW)
            .status()
            .await;
    }
    #[cfg(not(windows))]
    {
        let _ = Command::new("kill")
            .args(["-TERM", &pid.to_string()])
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .stdin(Stdio::null())
            .status()
            .await;
    }
}

async fn exec_with_timeout(program: &str, args: &[&str]) -> CmdOutcome {
    let mut cmd = Command::new(program);
    cmd.args(args)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .stdin(Stdio::null())
        // Dropping the child on timeout kills the direct process;
        // the explicit tree kill below covers grandchildren (M3 fix).
        .kill_on_drop(true);

    #[cfg(windows)]
    cmd.creation_flags(CREATE_NO_WINDOW);

    let child = match cmd.spawn() {
        Ok(child) => child,
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => return CmdOutcome::NotFound,
        Err(err) => return CmdOutcome::Failed(err.to_string()),
    };
    let pid = child.id();

    match timeout(CHECK_TIMEOUT, child.wait_with_output()).await {
        Ok(Ok(output)) => CmdOutcome::Finished {
            success: output.status.success(),
            stdout: output.stdout,
            stderr: output.stderr,
        },
        Ok(Err(err)) => CmdOutcome::Failed(err.to_string()),
        Err(_) => {
            if let Some(pid) = pid {
                kill_process_tree(pid).await;
            }
            CmdOutcome::TimedOut
        }
    }
}

async fn exec_in_wsl(distro: &str, user: Option<&str>, script: &str) -> CmdOutcome {
    let full_script = format!("{WSL_ENV_PREAMBLE}{script}");
    let mut args: Vec<&str> = vec!["-d", distro];
    if let Some(u) = user {
        args.push("-u");
        args.push(u);
    }
    args.extend_from_slice(&["-e", "bash", "-lc", &full_script]);
    exec_with_timeout("wsl", &args).await
}

fn find_vswhere_path() -> String {
    if let Ok(program_files_x86) = std::env::var("ProgramFiles(x86)") {
        let candidate = PathBuf::from(program_files_x86)
            .join("Microsoft Visual Studio")
            .join("Installer")
            .join("vswhere.exe");
        if candidate.exists() {
            return crate::services::paths::clean_path_str(&candidate.to_string_lossy());
        }
    }
    "vswhere".to_string()
}

fn first_nonempty_line(text: &str) -> String {
    text.lines()
        .map(str::trim)
        .find(|line| !line.is_empty())
        .unwrap_or("")
        .to_string()
}

fn needs_ubuntu_card(
    id: &str,
    title: &str,
    fix_action: Option<DoctorFixAction>,
) -> DoctorCheckResult {
    DoctorCheckResult {
        id: id.into(),
        title: title.into(),
        status: DoctorStatus::Missing,
        detail: "Needs Ubuntu".into(),
        fix_action,
    }
}

// ---------------------------------------------------------------------------
// Pure parsers (unit-tested with real sample output)
// ---------------------------------------------------------------------------

pub fn parse_swift_windows(success: bool, stdout: &str, stderr: &str) -> DoctorCheckResult {
    let combined = if stdout.trim().is_empty() {
        stderr
    } else {
        stdout
    };
    if success && combined.to_ascii_lowercase().contains("swift version") {
        let detail = first_nonempty_line(combined);
        return DoctorCheckResult {
            id: "swift_windows".into(),
            title: "Swift (Windows)".into(),
            status: DoctorStatus::Ok,
            detail,
            fix_action: None,
        };
    }

    DoctorCheckResult {
        id: "swift_windows".into(),
        title: "Swift (Windows)".into(),
        status: DoctorStatus::Warn,
        detail: "Only needed for Run on Windows".into(),
        fix_action: Some(DoctorFixAction::OpenInstallGuide {
            url: "https://www.swift.org/install/windows/".into(),
            label: "Install guide".into(),
        }),
    }
}

pub fn parse_vswhere(success: bool, stdout: &str) -> DoctorCheckResult {
    let trimmed = stdout.trim();
    if success && !trimmed.is_empty() {
        let version = first_nonempty_line(trimmed);
        return DoctorCheckResult {
            id: "vs_build_tools".into(),
            title: "VS C++ Build Tools".into(),
            status: DoctorStatus::Ok,
            detail: format!("Installed ({version})"),
            fix_action: None,
        };
    }

    DoctorCheckResult {
        id: "vs_build_tools".into(),
        title: "VS C++ Build Tools".into(),
        status: DoctorStatus::Missing,
        detail: "C++ Build Tools are needed for Windows Swift builds.".into(),
        fix_action: Some(DoctorFixAction::OpenInstallGuide {
            url: "https://visualstudio.microsoft.com/visual-cpp-build-tools/".into(),
            label: "Get Build Tools".into(),
        }),
    }
}

pub fn parse_wsl_status(success: bool, decoded: &str) -> DoctorCheckResult {
    let lower = decoded.to_ascii_lowercase();
    if success && (lower.contains("default version: 2") || lower.contains("version: 2")) {
        let detail = decoded
            .lines()
            .map(str::trim)
            .filter(|l| !l.is_empty())
            .collect::<Vec<_>>()
            .join(" · ");
        return DoctorCheckResult {
            id: "wsl_status".into(),
            title: "WSL2 Status".into(),
            status: DoctorStatus::Ok,
            detail: if detail.is_empty() {
                "WSL2 is installed and ready.".into()
            } else {
                detail
            },
            fix_action: None,
        };
    }

    if success && lower.contains("version: 1") {
        return DoctorCheckResult {
            id: "wsl_status".into(),
            title: "WSL2 Status".into(),
            status: DoctorStatus::Warn,
            detail: "WSL1 is default. iOS builds need WSL2.".into(),
            fix_action: Some(DoctorFixAction::RunWslInstall),
        };
    }

    DoctorCheckResult {
        id: "wsl_status".into(),
        title: "WSL2 Status".into(),
        status: DoctorStatus::Missing,
        detail: "WSL2 isn't set up yet.".into(),
        fix_action: Some(DoctorFixAction::RunWslInstall),
    }
}

pub fn parse_wsl_kernel_check(success: bool, decoded: &str) -> DoctorCheckResult {
    if success {
        if let Some(info) = parse_wsl_version(decoded) {
            if info.supports_usb {
                return DoctorCheckResult {
                    id: "wsl_kernel".into(),
                    title: "WSL Kernel (USB)".into(),
                    status: DoctorStatus::Ok,
                    detail: format!("Kernel {} supports USBIPD.", info.kernel_version),
                    fix_action: None,
                };
            }
            return DoctorCheckResult {
                id: "wsl_kernel".into(),
                title: "WSL Kernel (USB)".into(),
                status: DoctorStatus::Warn,
                detail: format!(
                    "Kernel {} is too old for USB. Run wsl --update.",
                    info.kernel_version
                ),
                fix_action: Some(DoctorFixAction::RunWslUpdate),
            };
        }
    }

    DoctorCheckResult {
        id: "wsl_kernel".into(),
        title: "WSL Kernel (USB)".into(),
        status: DoctorStatus::Warn,
        detail: "Could not read WSL kernel version. Run wsl --update.".into(),
        fix_action: Some(DoctorFixAction::RunWslUpdate),
    }
}

pub fn parse_wsl_distros(success: bool, decoded: &str) -> (DoctorCheckResult, Option<String>) {
    if !success || decoded.trim().is_empty() {
        return (
            DoctorCheckResult {
                id: "wsl_distros".into(),
                title: "WSL Distro (Ubuntu)".into(),
                status: DoctorStatus::Missing,
                detail: "Install Ubuntu".into(),
                fix_action: Some(DoctorFixAction::RunWslInstall),
            },
            None,
        );
    }

    let parsed = parse_wsl_distro_list(decoded);
    let chosen = pick_usable_distro(&parsed);

    if let Some(ref target) = chosen {
        let version = parsed
            .iter()
            .find(|d| &d.name == target)
            .map(|d| d.version)
            .unwrap_or(2);
        return (
            DoctorCheckResult {
                id: "wsl_distros".into(),
                title: "WSL Distro (Ubuntu)".into(),
                status: if version == 2 {
                    DoctorStatus::Ok
                } else {
                    DoctorStatus::Warn
                },
                detail: if version == 2 {
                    format!("Target: {target} (v{version})")
                } else {
                    format!("Target: {target} (v{version}) — WSL2 recommended")
                },
                fix_action: if version == 2 {
                    None
                } else {
                    Some(DoctorFixAction::RunWslInstall)
                },
            },
            Some(target.clone()),
        );
    }

    (
        DoctorCheckResult {
            id: "wsl_distros".into(),
            title: "WSL Distro (Ubuntu)".into(),
            status: DoctorStatus::Missing,
            detail: "Install Ubuntu".into(),
            fix_action: Some(DoctorFixAction::RunWslInstall),
        },
        None,
    )
}

pub fn parse_swift_wsl(success: bool, stdout: &str, stderr: &str) -> DoctorCheckResult {
    let combined = if stdout.trim().is_empty() {
        stderr
    } else {
        stdout
    };
    if success && combined.to_ascii_lowercase().contains("swift version") {
        let detail = first_nonempty_line(combined);
        return DoctorCheckResult {
            id: "swift_wsl".into(),
            title: "Swift (in WSL)".into(),
            status: DoctorStatus::Ok,
            detail,
            fix_action: None,
        };
    }

    DoctorCheckResult {
        id: "swift_wsl".into(),
        title: "Swift (in WSL)".into(),
        status: DoctorStatus::Missing,
        detail: "Swift toolchain isn't installed inside WSL yet.".into(),
        fix_action: Some(DoctorFixAction::RunWslSwiftInstall),
    }
}

pub fn parse_usbmuxd(success: bool, stdout: &str) -> DoctorCheckResult {
    let trimmed = stdout.trim();
    if success && !trimmed.is_empty() {
        return DoctorCheckResult {
            id: "usbmuxd_wsl".into(),
            title: "usbmuxd (in WSL)".into(),
            status: DoctorStatus::Ok,
            detail: format!("Found at {}", first_nonempty_line(trimmed)),
            fix_action: None,
        };
    }

    DoctorCheckResult {
        id: "usbmuxd_wsl".into(),
        title: "usbmuxd (in WSL)".into(),
        status: DoctorStatus::Missing,
        detail: "usbmuxd isn't installed in WSL (needed to talk to iPhone).".into(),
        fix_action: Some(DoctorFixAction::RunUsbmuxdInstall),
    }
}

pub fn parse_usbipd_list(success: bool, stdout: &str) -> DoctorCheckResult {
    if !success {
        return DoctorCheckResult {
            id: "usbipd_windows".into(),
            title: "USBIPD (Windows)".into(),
            status: DoctorStatus::Missing,
            detail: "usbipd-win isn't installed yet.".into(),
            fix_action: Some(DoctorFixAction::OpenInstallGuide {
                url: "https://github.com/dorssel/usbipd-win/releases".into(),
                label: "Install usbipd".into(),
            }),
        };
    }

    let lower = stdout.to_ascii_lowercase();
    if lower.contains("05ac:") || lower.contains("apple") || lower.contains("iphone") {
        let attached = lower.contains("attached");
        return DoctorCheckResult {
            id: "usbipd_windows".into(),
            title: "USBIPD (Windows)".into(),
            status: if attached {
                DoctorStatus::Ok
            } else {
                DoctorStatus::Warn
            },
            detail: if attached {
                "usbipd ready · Apple device attached to WSL.".into()
            } else {
                "Your iPhone isn't shared with WSL yet. Click Attach to share it.".into()
            },
            fix_action: if attached {
                None
            } else {
                Some(DoctorFixAction::BindUsbip)
            },
        };
    }

    DoctorCheckResult {
        id: "usbipd_windows".into(),
        title: "USBIPD (Windows)".into(),
        status: DoctorStatus::Ok,
        detail: "usbipd installed (no iPhone plugged in).".into(),
        fix_action: None,
    }
}

pub fn parse_xtool_version(success: bool, stdout: &str, stderr: &str) -> DoctorCheckResult {
    let stdout_trim = stdout.trim();
    let stderr_trim = stderr.trim();
    let combined = if stdout_trim.is_empty() {
        stderr_trim
    } else {
        stdout_trim
    };
    let lower = combined.to_ascii_lowercase();
    if success && !stdout_trim.is_empty() && !lower.contains("not found") {
        return DoctorCheckResult {
            id: "xtool_wsl".into(),
            title: "xtool install".into(),
            status: DoctorStatus::Ok,
            detail: format!("Installed ({})", first_nonempty_line(stdout_trim)),
            fix_action: None,
        };
    }

    if !success && !stderr_trim.is_empty() && !lower.contains("not found") {
        return DoctorCheckResult {
            id: "xtool_wsl".into(),
            title: "xtool install".into(),
            status: DoctorStatus::Error,
            detail: first_nonempty_line(stderr_trim),
            fix_action: Some(DoctorFixAction::RunXtoolInstall),
        };
    }

    DoctorCheckResult {
        id: "xtool_wsl".into(),
        title: "xtool install".into(),
        status: DoctorStatus::Missing,
        detail: "xtool isn't installed inside WSL yet.".into(),
        fix_action: Some(DoctorFixAction::RunXtoolInstall),
    }
}

pub fn parse_ios_sdk(success: bool, stdout: &str) -> DoctorCheckResult {
    let trimmed = stdout.trim();
    let lower = trimmed.to_ascii_lowercase();
    // Real outputs that mean "installed":
    // - `xtool sdk status`: "Darwin SDK is installed" + Path/Flavor/Version lines
    // - `swift sdk list`:    "darwin"
    // - legacy folder list:  "iPhoneOS18.2.sdk" / "...darwin.artifactbundle"
    let looks_installed = lower.contains("darwin")
        || lower.contains("iphoneos")
        || lower.contains("ios")
        || lower.contains(".sdk")
        || lower.contains("artifactbundle");
    if success && !trimmed.is_empty() && looks_installed {
        return DoctorCheckResult {
            id: "ios_sdk".into(),
            title: "iOS SDK (Xcode.xip)".into(),
            status: DoctorStatus::Ok,
            detail: first_nonempty_line(trimmed),
            fix_action: None,
        };
    }

    DoctorCheckResult {
        id: "ios_sdk".into(),
        title: "iOS SDK (Xcode.xip)".into(),
        status: DoctorStatus::Missing,
        detail: "Download Xcode.xip from Apple and install it via xtool.".into(),
        fix_action: Some(DoctorFixAction::SelectXcodeXip),
    }
}

// ---------------------------------------------------------------------------
// Async check runners (never throw)
// ---------------------------------------------------------------------------

async fn check_swift_windows() -> DoctorCheckResult {
    match exec_with_timeout("swift", &["--version"]).await {
        CmdOutcome::Finished {
            success,
            stdout,
            stderr,
        } => parse_swift_windows(
            success,
            &String::from_utf8_lossy(&stdout),
            &String::from_utf8_lossy(&stderr),
        ),
        CmdOutcome::NotFound => parse_swift_windows(false, "", ""),
        CmdOutcome::TimedOut => DoctorCheckResult {
            id: "swift_windows".into(),
            title: "Swift (Windows)".into(),
            status: DoctorStatus::Warn,
            detail: "Timed out checking swift --version (only needed for Run on Windows).".into(),
            fix_action: None,
        },
        CmdOutcome::Failed(err) => DoctorCheckResult {
            id: "swift_windows".into(),
            title: "Swift (Windows)".into(),
            status: DoctorStatus::Warn,
            detail: format!("Only needed for Run on Windows ({err})"),
            fix_action: None,
        },
    }
}

async fn check_vs_build_tools() -> DoctorCheckResult {
    let vswhere = find_vswhere_path();
    let args = [
        "-latest",
        "-products",
        "*",
        "-requires",
        "Microsoft.VisualStudio.Component.VC.Tools.x86.x64",
        "-property",
        "installationVersion",
    ];
    match exec_with_timeout(&vswhere, &args).await {
        CmdOutcome::Finished {
            success, stdout, ..
        } => parse_vswhere(success, &String::from_utf8_lossy(&stdout)),
        CmdOutcome::NotFound => parse_vswhere(false, ""),
        CmdOutcome::TimedOut => DoctorCheckResult {
            id: "vs_build_tools".into(),
            title: "VS C++ Build Tools".into(),
            status: DoctorStatus::Error,
            detail: "Timed out running vswhere.".into(),
            fix_action: None,
        },
        CmdOutcome::Failed(err) => DoctorCheckResult {
            id: "vs_build_tools".into(),
            title: "VS C++ Build Tools".into(),
            status: DoctorStatus::Error,
            detail: format!("Could not check VS Build Tools: {err}"),
            fix_action: None,
        },
    }
}

async fn check_wsl_status() -> DoctorCheckResult {
    match exec_with_timeout("wsl", &["--status"]).await {
        CmdOutcome::Finished {
            success,
            stdout,
            stderr,
        } => {
            let decoded = if stdout.is_empty() {
                decode_wsl_output(&stderr)
            } else {
                decode_wsl_output(&stdout)
            };
            parse_wsl_status(success, &decoded)
        }
        CmdOutcome::NotFound => parse_wsl_status(false, ""),
        CmdOutcome::TimedOut => DoctorCheckResult {
            id: "wsl_status".into(),
            title: "WSL2 Status".into(),
            status: DoctorStatus::Error,
            detail: "Timed out checking wsl --status.".into(),
            fix_action: Some(DoctorFixAction::RunWslInstall),
        },
        CmdOutcome::Failed(err) => DoctorCheckResult {
            id: "wsl_status".into(),
            title: "WSL2 Status".into(),
            status: DoctorStatus::Error,
            detail: format!("Could not check WSL2: {err}"),
            fix_action: Some(DoctorFixAction::RunWslInstall),
        },
    }
}

async fn check_wsl_kernel() -> DoctorCheckResult {
    match exec_with_timeout("wsl", &["--version"]).await {
        CmdOutcome::Finished {
            success,
            stdout,
            stderr,
        } => {
            let decoded = if stdout.is_empty() {
                decode_wsl_output(&stderr)
            } else {
                decode_wsl_output(&stdout)
            };
            parse_wsl_kernel_check(success, &decoded)
        }
        CmdOutcome::NotFound => parse_wsl_kernel_check(false, ""),
        CmdOutcome::TimedOut => DoctorCheckResult {
            id: "wsl_kernel".into(),
            title: "WSL Kernel (USB)".into(),
            status: DoctorStatus::Error,
            detail: "Timed out checking wsl --version.".into(),
            fix_action: Some(DoctorFixAction::RunWslUpdate),
        },
        CmdOutcome::Failed(err) => DoctorCheckResult {
            id: "wsl_kernel".into(),
            title: "WSL Kernel (USB)".into(),
            status: DoctorStatus::Error,
            detail: format!("Could not check WSL kernel: {err}"),
            fix_action: Some(DoctorFixAction::RunWslUpdate),
        },
    }
}

async fn check_wsl_distros() -> (DoctorCheckResult, Option<String>) {
    match exec_with_timeout("wsl", &["-l", "-v"]).await {
        CmdOutcome::Finished {
            success, stdout, ..
        } => {
            let decoded = decode_wsl_output(&stdout);
            parse_wsl_distros(success, &decoded)
        }
        CmdOutcome::NotFound => parse_wsl_distros(false, ""),
        CmdOutcome::TimedOut => (
            DoctorCheckResult {
                id: "wsl_distros".into(),
                title: "WSL Distro (Ubuntu)".into(),
                status: DoctorStatus::Error,
                detail: "Timed out listing WSL distros.".into(),
                fix_action: Some(DoctorFixAction::RunWslInstall),
            },
            None,
        ),
        CmdOutcome::Failed(err) => (
            DoctorCheckResult {
                id: "wsl_distros".into(),
                title: "WSL Distro (Ubuntu)".into(),
                status: DoctorStatus::Error,
                detail: format!("Could not list WSL distros: {err}"),
                fix_action: Some(DoctorFixAction::RunWslInstall),
            },
            None,
        ),
    }
}

async fn check_swift_wsl(target_distro: Option<&str>, user: Option<&str>) -> DoctorCheckResult {
    let Some(distro) = target_distro else {
        return needs_ubuntu_card(
            "swift_wsl",
            "Swift (in WSL)",
            Some(DoctorFixAction::RunWslSwiftInstall),
        );
    };

    match exec_in_wsl(distro, user, "swift --version").await {
        CmdOutcome::Finished {
            success,
            stdout,
            stderr,
        } => parse_swift_wsl(
            success,
            &String::from_utf8_lossy(&stdout),
            &String::from_utf8_lossy(&stderr),
        ),
        CmdOutcome::NotFound => parse_swift_wsl(false, "", ""),
        CmdOutcome::TimedOut => DoctorCheckResult {
            id: "swift_wsl".into(),
            title: "Swift (in WSL)".into(),
            status: DoctorStatus::Error,
            detail: format!("Timed out checking Swift inside {distro}."),
            fix_action: Some(DoctorFixAction::RunWslSwiftInstall),
        },
        CmdOutcome::Failed(err) => DoctorCheckResult {
            id: "swift_wsl".into(),
            title: "Swift (in WSL)".into(),
            status: DoctorStatus::Error,
            detail: format!("Could not check Swift in {distro}: {err}"),
            fix_action: Some(DoctorFixAction::RunWslSwiftInstall),
        },
    }
}

async fn check_usbmuxd_wsl(target_distro: Option<&str>, user: Option<&str>) -> DoctorCheckResult {
    let Some(distro) = target_distro else {
        return needs_ubuntu_card(
            "usbmuxd_wsl",
            "usbmuxd (in WSL)",
            Some(DoctorFixAction::RunUsbmuxdInstall),
        );
    };

    match exec_in_wsl(distro, user, "which usbmuxd").await {
        CmdOutcome::Finished {
            success, stdout, ..
        } => parse_usbmuxd(success, &String::from_utf8_lossy(&stdout)),
        CmdOutcome::NotFound => parse_usbmuxd(false, ""),
        CmdOutcome::TimedOut => DoctorCheckResult {
            id: "usbmuxd_wsl".into(),
            title: "usbmuxd (in WSL)".into(),
            status: DoctorStatus::Error,
            detail: format!("Timed out checking usbmuxd in {distro}."),
            fix_action: Some(DoctorFixAction::RunUsbmuxdInstall),
        },
        CmdOutcome::Failed(err) => DoctorCheckResult {
            id: "usbmuxd_wsl".into(),
            title: "usbmuxd (in WSL)".into(),
            status: DoctorStatus::Error,
            detail: format!("Could not check usbmuxd in {distro}: {err}"),
            fix_action: Some(DoctorFixAction::RunUsbmuxdInstall),
        },
    }
}

async fn check_usbipd_windows() -> DoctorCheckResult {
    let usbipd_path = resolve_usbipd_path();
    match exec_with_timeout(&usbipd_path, &["list"]).await {
        CmdOutcome::Finished {
            success, stdout, ..
        } => parse_usbipd_list(success, &String::from_utf8_lossy(&stdout)),
        CmdOutcome::NotFound => parse_usbipd_list(false, ""),
        CmdOutcome::TimedOut => DoctorCheckResult {
            id: "usbipd_windows".into(),
            title: "USBIPD (Windows)".into(),
            status: DoctorStatus::Error,
            detail: "Timed out running usbipd list.".into(),
            fix_action: None,
        },
        CmdOutcome::Failed(err) => DoctorCheckResult {
            id: "usbipd_windows".into(),
            title: "USBIPD (Windows)".into(),
            status: DoctorStatus::Error,
            detail: format!("Could not check usbipd: {err}"),
            fix_action: None,
        },
    }
}

async fn check_xtool_wsl(target_distro: Option<&str>, user: Option<&str>) -> DoctorCheckResult {
    let Some(distro) = target_distro else {
        return needs_ubuntu_card(
            "xtool_wsl",
            "xtool install",
            Some(DoctorFixAction::RunXtoolInstall),
        );
    };

    match exec_in_wsl(distro, user, "xtool --version").await {
        CmdOutcome::Finished {
            success,
            stdout,
            stderr,
        } => parse_xtool_version(
            success,
            &String::from_utf8_lossy(&stdout),
            &String::from_utf8_lossy(&stderr),
        ),
        CmdOutcome::NotFound => parse_xtool_version(false, "", ""),
        CmdOutcome::TimedOut => DoctorCheckResult {
            id: "xtool_wsl".into(),
            title: "xtool install".into(),
            status: DoctorStatus::Error,
            detail: format!("Timed out checking xtool in {distro}."),
            fix_action: Some(DoctorFixAction::RunXtoolInstall),
        },
        CmdOutcome::Failed(err) => DoctorCheckResult {
            id: "xtool_wsl".into(),
            title: "xtool install".into(),
            status: DoctorStatus::Error,
            detail: format!("Could not check xtool in {distro}: {err}"),
            fix_action: Some(DoctorFixAction::RunXtoolInstall),
        },
    }
}

async fn check_ios_sdk(target_distro: Option<&str>, user: Option<&str>) -> DoctorCheckResult {
    let Some(distro) = target_distro else {
        return needs_ubuntu_card(
            "ios_sdk",
            "iOS SDK (Xcode.xip)",
            Some(DoctorFixAction::SelectXcodeXip),
        );
    };

    // `xtool sdk list` never existed; the documented checks are
    // `xtool sdk status` (xtool >= 1.18) and `swift sdk list`, with the
    // install folder as a last resort. The SDK lives under
    // ~/.swiftpm/swift-sdks/darwin.artifactbundle (not ~/.xtool/SDK).
    let cmd = "xtool sdk status 2>/dev/null || swift sdk list 2>/dev/null || ls ~/.swiftpm/swift-sdks 2>/dev/null";
    match exec_in_wsl(distro, user, cmd).await {
        CmdOutcome::Finished {
            success, stdout, ..
        } => parse_ios_sdk(success, &String::from_utf8_lossy(&stdout)),
        CmdOutcome::NotFound => parse_ios_sdk(false, ""),
        CmdOutcome::TimedOut => DoctorCheckResult {
            id: "ios_sdk".into(),
            title: "iOS SDK (Xcode.xip)".into(),
            status: DoctorStatus::Error,
            detail: format!("Timed out checking installed iOS SDK in {distro}."),
            fix_action: Some(DoctorFixAction::SelectXcodeXip),
        },
        CmdOutcome::Failed(err) => DoctorCheckResult {
            id: "ios_sdk".into(),
            title: "iOS SDK (Xcode.xip)".into(),
            status: DoctorStatus::Error,
            detail: format!("Could not check iOS SDK in {distro}: {err}"),
            fix_action: Some(DoctorFixAction::SelectXcodeXip),
        },
    }
}

fn check_github_token() -> DoctorCheckResult {
    match keyring::Entry::new("wswift", "github-token") {
        Ok(entry) => match entry.get_password() {
            Ok(token) if !token.trim().is_empty() => DoctorCheckResult {
                id: "github_token".into(),
                title: "GitHub Token (Cloud Mac)".into(),
                status: DoctorStatus::Ok,
                detail: "Saved securely in Windows Credential Manager.".into(),
                fix_action: None,
            },
            _ => DoctorCheckResult {
                id: "github_token".into(),
                title: "GitHub Token (Cloud Mac)".into(),
                status: DoctorStatus::Warn,
                detail: "Optional — only needed for Cloud Mac builds.".into(),
                fix_action: Some(DoctorFixAction::ConfigureGithubToken),
            },
        },
        Err(err) => DoctorCheckResult {
            id: "github_token".into(),
            title: "GitHub Token (Cloud Mac)".into(),
            status: DoctorStatus::Error,
            detail: format!("Could not read Windows Credential Manager: {err}"),
            fix_action: Some(DoctorFixAction::ConfigureGithubToken),
        },
    }
}

// ---------------------------------------------------------------------------
// Tauri commands
// ---------------------------------------------------------------------------

#[tauri::command]
pub async fn run_all_checks(
    db: State<'_, Database>,
    wsl_state: State<'_, WslState>,
) -> Result<Vec<DoctorCheckResult>, AppError> {
    let (swift_win, vs_bt, wsl_stat, wsl_kern, (wsl_dist, target_distro), usbipd, gh_token) = tokio::join!(
        check_swift_windows(),
        check_vs_build_tools(),
        check_wsl_status(),
        check_wsl_kernel(),
        check_wsl_distros(),
        check_usbipd_windows(),
        tokio::task::spawn_blocking(check_github_token),
    );

    wsl_state.set_target(target_distro.clone());
    if let Some(ref d) = target_distro {
        let _ = db.set_setting(SETTING_WSL_DISTRO, d);
    }
    let target_user = wsl_state.get_user();

    let target_ref = target_distro.as_deref();
    let user_ref = target_user.as_deref();
    let (swift_wsl, usbmuxd, xtool, ios_sdk) = tokio::join!(
        check_swift_wsl(target_ref, user_ref),
        check_usbmuxd_wsl(target_ref, user_ref),
        check_xtool_wsl(target_ref, user_ref),
        check_ios_sdk(target_ref, user_ref),
    );

    let github_result = gh_token.unwrap_or_else(|err| DoctorCheckResult {
        id: "github_token".into(),
        title: "GitHub Token (Cloud Mac)".into(),
        status: DoctorStatus::Error,
        detail: format!("Credential check panicked: {err}"),
        fix_action: Some(DoctorFixAction::ConfigureGithubToken),
    });

    Ok(vec![
        swift_win,
        vs_bt,
        wsl_stat,
        wsl_kern,
        wsl_dist,
        swift_wsl,
        usbmuxd,
        usbipd,
        xtool,
        ios_sdk,
        github_result,
    ])
}

#[tauri::command]
pub async fn run_single_check(
    wsl_state: State<'_, WslState>,
    check_id: String,
) -> Result<DoctorCheckResult, AppError> {
    let user = wsl_state.get_user();
    let user_ref = user.as_deref();

    let result = match check_id.as_str() {
        "swift_windows" => check_swift_windows().await,
        "vs_build_tools" => check_vs_build_tools().await,
        "wsl_status" => check_wsl_status().await,
        "wsl_kernel" => check_wsl_kernel().await,
        "wsl_distros" => {
            let (card, target) = check_wsl_distros().await;
            wsl_state.set_target(target);
            card
        }
        "swift_wsl" => {
            let target = resolve_target_distro(&wsl_state).await;
            check_swift_wsl(target.as_deref(), user_ref).await
        }
        "usbmuxd_wsl" => {
            let target = resolve_target_distro(&wsl_state).await;
            check_usbmuxd_wsl(target.as_deref(), user_ref).await
        }
        "usbipd_windows" => check_usbipd_windows().await,
        "xtool_wsl" => {
            let target = resolve_target_distro(&wsl_state).await;
            check_xtool_wsl(target.as_deref(), user_ref).await
        }
        "ios_sdk" => {
            let target = resolve_target_distro(&wsl_state).await;
            check_ios_sdk(target.as_deref(), user_ref).await
        }
        "github_token" => tokio::task::spawn_blocking(check_github_token)
            .await
            .unwrap_or_else(|err| DoctorCheckResult {
                id: "github_token".into(),
                title: "GitHub Token (Cloud Mac)".into(),
                status: DoctorStatus::Error,
                detail: format!("Credential check panicked: {err}"),
                fix_action: Some(DoctorFixAction::ConfigureGithubToken),
            }),
        other => {
            return Err(AppError::new(
                "UNKNOWN_CHECK",
                format!("Unknown doctor check '{other}'."),
            ));
        }
    };

    Ok(result)
}

async fn resolve_target_distro(wsl_state: &WslState) -> Option<String> {
    if let Some(existing) = wsl_state.get_target() {
        return Some(existing);
    }
    let (_, target) = check_wsl_distros().await;
    wsl_state.set_target(target.clone());
    target
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_swift_windows_version_as_optional_warn_when_missing() {
        let ok = parse_swift_windows(
            true,
            "Swift version 6.0.2 (swift-6.0.2-RELEASE)\nTarget: x86_64-unknown-windows-msvc\n",
            "",
        );
        assert_eq!(ok.status, DoctorStatus::Ok);
        assert!(ok.detail.contains("6.0.2"));

        let missing = parse_swift_windows(false, "", "'swift' is not recognized");
        assert_eq!(missing.status, DoctorStatus::Warn);
        assert_eq!(missing.detail, "Only needed for Run on Windows");
        assert!(missing.fix_action.is_some());
    }

    #[test]
    fn parses_vswhere_output() {
        let ok = parse_vswhere(true, "17.12.35527.113\r\n");
        assert_eq!(ok.status, DoctorStatus::Ok);
        assert!(ok.detail.contains("17.12.35527.113"));

        let missing = parse_vswhere(true, "");
        assert_eq!(missing.status, DoctorStatus::Missing);
    }

    #[test]
    fn parses_wsl_status_output() {
        let ok = parse_wsl_status(
            true,
            "Default Distribution: Ubuntu\r\nDefault Version: 2\r\n",
        );
        assert_eq!(ok.status, DoctorStatus::Ok);
        assert!(ok.detail.contains("Ubuntu"));

        let v1 = parse_wsl_status(true, "Default Version: 1\r\n");
        assert_eq!(v1.status, DoctorStatus::Warn);

        let missing = parse_wsl_status(false, "WSL is not installed.");
        assert_eq!(missing.status, DoctorStatus::Missing);
    }

    #[test]
    fn parses_wsl_kernel_check_output() {
        let ok = parse_wsl_kernel_check(
            true,
            "WSL version: 2.3.26.0\r\nKernel version: 5.15.167.4-1\r\n",
        );
        assert_eq!(ok.status, DoctorStatus::Ok);

        let old =
            parse_wsl_kernel_check(true, "Kernel version: 5.4.72-microsoft-standard-WSL2\r\n");
        assert_eq!(old.status, DoctorStatus::Warn);
        assert!(matches!(
            old.fix_action,
            Some(DoctorFixAction::RunWslUpdate)
        ));
    }

    #[test]
    fn parses_wsl_distros_ignoring_docker_desktop() {
        let docker_only =
            "  NAME              STATE           VERSION\r\n* docker-desktop    Stopped         2\r\n";
        let (card, target) = parse_wsl_distros(true, docker_only);
        assert_eq!(card.status, DoctorStatus::Missing);
        assert_eq!(card.detail, "Install Ubuntu");
        assert_eq!(target, None);

        let ubuntu =
            "  NAME              STATE           VERSION\r\n* docker-desktop    Stopped         2\r\n  Ubuntu-24.04      Stopped         2\r\n";
        let (card, target) = parse_wsl_distros(true, ubuntu);
        assert_eq!(card.status, DoctorStatus::Ok);
        assert_eq!(target.as_deref(), Some("Ubuntu-24.04"));
        assert!(card.detail.contains("Ubuntu-24.04"));

        let (empty_card, empty_target) = parse_wsl_distros(false, "");
        assert_eq!(empty_card.status, DoctorStatus::Missing);
        assert_eq!(empty_card.detail, "Install Ubuntu");
        assert_eq!(empty_target, None);
    }

    #[test]
    fn parses_swift_wsl_output() {
        let ok = parse_swift_wsl(true, "Swift version 6.4 (swift-6.4-RELEASE)\n", "");
        assert_eq!(ok.status, DoctorStatus::Ok);
        let missing = parse_swift_wsl(false, "", "bash: swift: command not found");
        assert_eq!(missing.status, DoctorStatus::Missing);
    }

    #[test]
    fn parses_usbmuxd_output() {
        let ok = parse_usbmuxd(true, "/usr/sbin/usbmuxd\n");
        assert_eq!(ok.status, DoctorStatus::Ok);
        let missing = parse_usbmuxd(false, "");
        assert_eq!(missing.status, DoctorStatus::Missing);
    }

    #[test]
    fn parses_usbipd_list_output() {
        let none = parse_usbipd_list(false, "");
        assert_eq!(none.status, DoctorStatus::Missing);

        let idle = parse_usbipd_list(true, "Connected:\nBUSID  VID:PID    DEVICE  STATE\n");
        assert_eq!(idle.status, DoctorStatus::Ok);

        let unattached = parse_usbipd_list(
            true,
            "Connected:\nBUSID  VID:PID    DEVICE                    STATE\n2-4    05ac:12a8  Apple Mobile Device USB   Shared\n",
        );
        assert_eq!(unattached.status, DoctorStatus::Warn);

        let attached = parse_usbipd_list(
            true,
            "Connected:\nBUSID  VID:PID    DEVICE                    STATE\n2-4    05ac:12a8  Apple Mobile Device USB   Attached\n",
        );
        assert_eq!(attached.status, DoctorStatus::Ok);
    }

    #[test]
    fn parses_xtool_version_output() {
        let ok = parse_xtool_version(true, "xtool 1.5.0\n", "");
        assert_eq!(ok.status, DoctorStatus::Ok);
        let missing = parse_xtool_version(false, "", "bash: xtool: command not found");
        assert_eq!(missing.status, DoctorStatus::Missing);
    }

    #[test]
    fn parses_ios_sdk_output() {
        let ok = parse_ios_sdk(true, "iPhoneOS18.2.sdk\n");
        assert_eq!(ok.status, DoctorStatus::Ok);
        let missing = parse_ios_sdk(true, "");
        assert_eq!(missing.status, DoctorStatus::Missing);
    }

    #[test]
    fn parses_real_installed_sdk_output() {
        // Real `xtool sdk status` output after installing Xcode_27.3.xip
        // (xtool 1.26.0): the old parser failed this because none of the
        // text contains "iphoneos"/"ios".
        let status = concat!(
            "Darwin SDK is installed\n",
            "  Path: /home/jojoubu/.swiftpm/swift-sdks/darwin.artifactbundle\n",
            "  Flavor: normal\n",
            "  Version: epoch=4,darwinTools=1.1.0,oam=1.4.1\n",
        );
        let ok = parse_ios_sdk(true, status);
        assert_eq!(ok.status, DoctorStatus::Ok);
        assert_eq!(ok.detail, "Darwin SDK is installed");
        assert!(ok.fix_action.is_none());

        // Real `swift sdk list` output.
        let swift_list = parse_ios_sdk(true, "darwin\n");
        assert_eq!(swift_list.status, DoctorStatus::Ok);

        // A real failed install must still be Missing.
        let failed = parse_ios_sdk(
            false,
            "Error: Could not read Darwin SDK metadata at /home/u/.swiftpm/swift-sdks",
        );
        assert_eq!(failed.status, DoctorStatus::Missing);
        assert_eq!(failed.fix_action, Some(DoctorFixAction::SelectXcodeXip));
    }
}
