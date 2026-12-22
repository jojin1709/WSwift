//! Environment Doctor checks (parallel, 8s timeout, never throw).

use std::path::PathBuf;
use std::process::Stdio;
use std::time::Duration;

use tokio::process::Command;
use tokio::time::timeout;

use crate::commands::wsl::decode_wsl_output;
use crate::models::{AppError, DoctorCheckResult, DoctorFixAction, DoctorStatus};

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

const CHECK_TIMEOUT: Duration = Duration::from_secs(8);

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

async fn exec_with_timeout(program: &str, args: &[&str]) -> CmdOutcome {
    let mut cmd = Command::new(program);
    cmd.args(args)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .stdin(Stdio::null());

    #[cfg(windows)]
    cmd.creation_flags(CREATE_NO_WINDOW);

    match timeout(CHECK_TIMEOUT, cmd.output()).await {
        Ok(Ok(output)) => CmdOutcome::Finished {
            success: output.status.success(),
            stdout: output.stdout,
            stderr: output.stderr,
        },
        Ok(Err(err)) if err.kind() == std::io::ErrorKind::NotFound => CmdOutcome::NotFound,
        Ok(Err(err)) => CmdOutcome::Failed(err.to_string()),
        Err(_) => CmdOutcome::TimedOut,
    }
}

fn find_vswhere_path() -> String {
    if let Ok(program_files_x86) = std::env::var("ProgramFiles(x86)") {
        let candidate = PathBuf::from(program_files_x86)
            .join("Microsoft Visual Studio")
            .join("Installer")
            .join("vswhere.exe");
        if candidate.exists() {
            return candidate.to_string_lossy().to_string();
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
        status: DoctorStatus::Missing,
        detail: "Swift toolchain isn't installed on Windows yet.".into(),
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

pub fn parse_wsl_distros(success: bool, decoded: &str) -> DoctorCheckResult {
    if !success || decoded.trim().is_empty() {
        return DoctorCheckResult {
            id: "wsl_distros".into(),
            title: "WSL Distro (Ubuntu)".into(),
            status: DoctorStatus::Missing,
            detail: "No WSL Linux distros found yet.".into(),
            fix_action: Some(DoctorFixAction::RunWslInstall),
        };
    }

    let mut has_ubuntu_v2 = false;
    let mut distros: Vec<String> = Vec::new();

    for line in decoded.lines().skip(1) {
        let cleaned = line.trim().trim_start_matches('*').trim();
        if cleaned.is_empty() {
            continue;
        }
        let parts: Vec<&str> = cleaned.split_whitespace().collect();
        if let Some(name) = parts.first() {
            let version = parts.last().copied().unwrap_or("?");
            distros.push(format!("{name} (v{version})"));
            if name.to_ascii_lowercase().contains("ubuntu") && version == "2" {
                has_ubuntu_v2 = true;
            }
        }
    }

    if has_ubuntu_v2 {
        return DoctorCheckResult {
            id: "wsl_distros".into(),
            title: "WSL Distro (Ubuntu)".into(),
            status: DoctorStatus::Ok,
            detail: distros.join(", "),
            fix_action: None,
        };
    }

    if !distros.is_empty() {
        return DoctorCheckResult {
            id: "wsl_distros".into(),
            title: "WSL Distro (Ubuntu)".into(),
            status: DoctorStatus::Warn,
            detail: format!("Found: {}. Ubuntu WSL2 recommended.", distros.join(", ")),
            fix_action: Some(DoctorFixAction::RunWslInstall),
        };
    }

    DoctorCheckResult {
        id: "wsl_distros".into(),
        title: "WSL Distro (Ubuntu)".into(),
        status: DoctorStatus::Missing,
        detail: "No WSL Linux distros installed.".into(),
        fix_action: Some(DoctorFixAction::RunWslInstall),
    }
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
    if lower.contains("apple") || lower.contains("iphone") {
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
    let combined = if stdout.trim().is_empty() {
        stderr
    } else {
        stdout
    };
    let lower = combined.to_ascii_lowercase();
    if success && !combined.trim().is_empty() && !lower.contains("not found") {
        return DoctorCheckResult {
            id: "xtool_wsl".into(),
            title: "xtool (in WSL)".into(),
            status: DoctorStatus::Ok,
            detail: format!("Installed ({})", first_nonempty_line(combined)),
            fix_action: None,
        };
    }

    DoctorCheckResult {
        id: "xtool_wsl".into(),
        title: "xtool (in WSL)".into(),
        status: DoctorStatus::Missing,
        detail: "xtool isn't installed inside WSL yet.".into(),
        fix_action: Some(DoctorFixAction::RunXtoolInstall),
    }
}

pub fn parse_ios_sdk(success: bool, stdout: &str) -> DoctorCheckResult {
    let trimmed = stdout.trim();
    let lower = trimmed.to_ascii_lowercase();
    if success && !trimmed.is_empty() && (lower.contains("iphoneos") || lower.contains("ios")) {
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
            status: DoctorStatus::Error,
            detail: "Timed out checking swift --version.".into(),
            fix_action: None,
        },
        CmdOutcome::Failed(err) => DoctorCheckResult {
            id: "swift_windows".into(),
            title: "Swift (Windows)".into(),
            status: DoctorStatus::Error,
            detail: format!("Could not check Swift: {err}"),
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

async fn check_wsl_distros() -> DoctorCheckResult {
    match exec_with_timeout("wsl", &["-l", "-v"]).await {
        CmdOutcome::Finished {
            success, stdout, ..
        } => {
            let decoded = decode_wsl_output(&stdout);
            parse_wsl_distros(success, &decoded)
        }
        CmdOutcome::NotFound => parse_wsl_distros(false, ""),
        CmdOutcome::TimedOut => DoctorCheckResult {
            id: "wsl_distros".into(),
            title: "WSL Distro (Ubuntu)".into(),
            status: DoctorStatus::Error,
            detail: "Timed out listing WSL distros.".into(),
            fix_action: Some(DoctorFixAction::RunWslInstall),
        },
        CmdOutcome::Failed(err) => DoctorCheckResult {
            id: "wsl_distros".into(),
            title: "WSL Distro (Ubuntu)".into(),
            status: DoctorStatus::Error,
            detail: format!("Could not list WSL distros: {err}"),
            fix_action: Some(DoctorFixAction::RunWslInstall),
        },
    }
}

async fn check_swift_wsl() -> DoctorCheckResult {
    match exec_with_timeout("wsl", &["-e", "bash", "-lc", "swift --version"]).await {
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
            detail: "Timed out checking Swift inside WSL.".into(),
            fix_action: Some(DoctorFixAction::RunWslSwiftInstall),
        },
        CmdOutcome::Failed(err) => DoctorCheckResult {
            id: "swift_wsl".into(),
            title: "Swift (in WSL)".into(),
            status: DoctorStatus::Error,
            detail: format!("Could not check Swift in WSL: {err}"),
            fix_action: Some(DoctorFixAction::RunWslSwiftInstall),
        },
    }
}

async fn check_usbmuxd_wsl() -> DoctorCheckResult {
    match exec_with_timeout("wsl", &["-e", "bash", "-lc", "which usbmuxd"]).await {
        CmdOutcome::Finished {
            success, stdout, ..
        } => parse_usbmuxd(success, &String::from_utf8_lossy(&stdout)),
        CmdOutcome::NotFound => parse_usbmuxd(false, ""),
        CmdOutcome::TimedOut => DoctorCheckResult {
            id: "usbmuxd_wsl".into(),
            title: "usbmuxd (in WSL)".into(),
            status: DoctorStatus::Error,
            detail: "Timed out checking usbmuxd in WSL.".into(),
            fix_action: Some(DoctorFixAction::RunUsbmuxdInstall),
        },
        CmdOutcome::Failed(err) => DoctorCheckResult {
            id: "usbmuxd_wsl".into(),
            title: "usbmuxd (in WSL)".into(),
            status: DoctorStatus::Error,
            detail: format!("Could not check usbmuxd: {err}"),
            fix_action: Some(DoctorFixAction::RunUsbmuxdInstall),
        },
    }
}

async fn check_usbipd_windows() -> DoctorCheckResult {
    match exec_with_timeout("usbipd", &["list"]).await {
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

async fn check_xtool_wsl() -> DoctorCheckResult {
    match exec_with_timeout("wsl", &["-e", "bash", "-lc", "xtool --version"]).await {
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
            title: "xtool (in WSL)".into(),
            status: DoctorStatus::Error,
            detail: "Timed out checking xtool in WSL.".into(),
            fix_action: Some(DoctorFixAction::RunXtoolInstall),
        },
        CmdOutcome::Failed(err) => DoctorCheckResult {
            id: "xtool_wsl".into(),
            title: "xtool (in WSL)".into(),
            status: DoctorStatus::Error,
            detail: format!("Could not check xtool: {err}"),
            fix_action: Some(DoctorFixAction::RunXtoolInstall),
        },
    }
}

async fn check_ios_sdk() -> DoctorCheckResult {
    let cmd = "xtool sdk list 2>/dev/null || ls ~/.xtool/SDK 2>/dev/null";
    match exec_with_timeout("wsl", &["-e", "bash", "-lc", cmd]).await {
        CmdOutcome::Finished {
            success, stdout, ..
        } => parse_ios_sdk(success, &String::from_utf8_lossy(&stdout)),
        CmdOutcome::NotFound => parse_ios_sdk(false, ""),
        CmdOutcome::TimedOut => DoctorCheckResult {
            id: "ios_sdk".into(),
            title: "iOS SDK (Xcode.xip)".into(),
            status: DoctorStatus::Error,
            detail: "Timed out checking installed iOS SDK.".into(),
            fix_action: Some(DoctorFixAction::SelectXcodeXip),
        },
        CmdOutcome::Failed(err) => DoctorCheckResult {
            id: "ios_sdk".into(),
            title: "iOS SDK (Xcode.xip)".into(),
            status: DoctorStatus::Error,
            detail: format!("Could not check iOS SDK: {err}"),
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
                status: DoctorStatus::Missing,
                detail: "Not configured yet. Needed only for Cloud Mac builds.".into(),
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
pub async fn run_all_checks() -> Result<Vec<DoctorCheckResult>, AppError> {
    let (
        swift_win,
        vs_bt,
        wsl_stat,
        wsl_dist,
        swift_wsl,
        usbmuxd,
        usbipd,
        xtool,
        ios_sdk,
        gh_token,
    ) = tokio::join!(
        check_swift_windows(),
        check_vs_build_tools(),
        check_wsl_status(),
        check_wsl_distros(),
        check_swift_wsl(),
        check_usbmuxd_wsl(),
        check_usbipd_windows(),
        check_xtool_wsl(),
        check_ios_sdk(),
        tokio::task::spawn_blocking(check_github_token),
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
pub async fn run_single_check(check_id: String) -> Result<DoctorCheckResult, AppError> {
    let result = match check_id.as_str() {
        "swift_windows" => check_swift_windows().await,
        "vs_build_tools" => check_vs_build_tools().await,
        "wsl_status" => check_wsl_status().await,
        "wsl_distros" => check_wsl_distros().await,
        "swift_wsl" => check_swift_wsl().await,
        "usbmuxd_wsl" => check_usbmuxd_wsl().await,
        "usbipd_windows" => check_usbipd_windows().await,
        "xtool_wsl" => check_xtool_wsl().await,
        "ios_sdk" => check_ios_sdk().await,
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_swift_windows_version() {
        let ok = parse_swift_windows(
            true,
            "Swift version 6.0.2 (swift-6.0.2-RELEASE)\nTarget: x86_64-unknown-windows-msvc\n",
            "",
        );
        assert_eq!(ok.status, DoctorStatus::Ok);
        assert!(ok.detail.contains("6.0.2"));

        let missing = parse_swift_windows(false, "", "'swift' is not recognized");
        assert_eq!(missing.status, DoctorStatus::Missing);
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
    fn parses_wsl_distros_output() {
        let sample = "  NAME      STATE           VERSION\r\n* Ubuntu    Running         2\r\n";
        let ok = parse_wsl_distros(true, sample);
        assert_eq!(ok.status, DoctorStatus::Ok);
        assert!(ok.detail.contains("Ubuntu (v2)"));

        let other = "  NAME      STATE           VERSION\r\n* Debian    Stopped         2\r\n";
        let warn = parse_wsl_distros(true, other);
        assert_eq!(warn.status, DoctorStatus::Warn);

        let empty = parse_wsl_distros(false, "");
        assert_eq!(empty.status, DoctorStatus::Missing);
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
}
