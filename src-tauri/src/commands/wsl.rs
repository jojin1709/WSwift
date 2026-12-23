// SPDX-License-Identifier: AGPL-3.0-only
//! WSL2 helpers: UTF-16LE decoding, distro/user targeting, validators, USBIPD parser, and path conversion.

use std::process::Stdio;
use std::sync::RwLock;

use tauri::State;
use tokio::process::Command;

use crate::models::{AppError, UsbipDevice};
use crate::services::db::{Database, SETTING_WSL_DISTRO, SETTING_WSL_USER};

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

/// Distros managed by Docker Desktop that must never be targeted for Swift/iOS builds.
const IGNORED_DISTROS: &[&str] = &["docker-desktop", "docker-desktop-data"];

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct WslDistro {
    pub name: String,
    pub state: String,
    pub version: u8,
}

/// Shared app state storing the selected usable WSL distro name and Linux username.
#[derive(Default)]
pub struct WslState {
    target_distro: RwLock<Option<String>>,
    target_user: RwLock<Option<String>>,
}

impl WslState {
    pub fn get_target(&self) -> Option<String> {
        self.target_distro
            .read()
            .ok()
            .and_then(|guard| guard.clone())
    }

    pub fn set_target(&self, distro: Option<String>) {
        if let Ok(mut guard) = self.target_distro.write() {
            *guard = distro;
        }
    }

    pub fn get_user(&self) -> Option<String> {
        self.target_user.read().ok().and_then(|guard| guard.clone())
    }

    pub fn set_user(&self, user: Option<String>) {
        if let Ok(mut guard) = self.target_user.write() {
            *guard = user;
        }
    }
}

/// Validates a Linux username against `^[a-z_][a-z0-9_-]{0,30}$`.
pub fn validate_linux_username(username: &str) -> Result<String, AppError> {
    let trimmed = username.trim();
    let bytes = trimmed.as_bytes();
    if bytes.is_empty() || bytes.len() > 31 {
        return Err(AppError::new(
            "INVALID_USERNAME",
            "Username must be 1 to 31 characters (lowercase letters, numbers, _ or -).",
        ));
    }

    let first = bytes[0];
    if !(first.is_ascii_lowercase() || first == b'_') {
        return Err(AppError::new(
            "INVALID_USERNAME",
            "Username must start with a lowercase letter or underscore.",
        ));
    }

    if !bytes[1..]
        .iter()
        .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || *b == b'_' || *b == b'-')
    {
        return Err(AppError::new(
            "INVALID_USERNAME",
            "Username may only contain lowercase letters, digits, underscores, and hyphens.",
        ));
    }

    Ok(trimmed.to_string())
}

/// Validates a USBIPD bus ID against `^\d+-\d+(\.\d+)*$`.
pub fn validate_busid(busid: &str) -> Result<String, AppError> {
    let trimmed = busid.trim();
    let Some((left, right)) = trimmed.split_once('-') else {
        return Err(AppError::new(
            "INVALID_BUSID",
            "Bus ID must look like 2-4 or 1-3.2.",
        ));
    };

    if left.is_empty() || !left.bytes().all(|b| b.is_ascii_digit()) {
        return Err(AppError::new(
            "INVALID_BUSID",
            "Bus ID must look like 2-4 or 1-3.2.",
        ));
    }

    let segments: Vec<&str> = right.split('.').collect();
    if segments.is_empty()
        || segments
            .iter()
            .any(|seg| seg.is_empty() || !seg.bytes().all(|b| b.is_ascii_digit()))
    {
        return Err(AppError::new(
            "INVALID_BUSID",
            "Bus ID must look like 2-4 or 1-3.2.",
        ));
    }

    Ok(trimmed.to_string())
}

/// Decodes raw bytes emitted by `wsl.exe` on Windows.
///
/// `wsl --status`, `wsl --version`, and `wsl -l -v` typically emit UTF-16LE (with or without BOM).
/// If the bytes look like plain UTF-8 (no NUL bytes and no UTF-16LE BOM), falls back to UTF-8.
pub fn decode_wsl_output(bytes: &[u8]) -> String {
    if bytes.is_empty() {
        return String::new();
    }

    let has_utf16le_bom = bytes.starts_with(&[0xFF, 0xFE]);
    let looks_utf16le = has_utf16le_bom || bytes.contains(&0);

    if looks_utf16le {
        let slice = if has_utf16le_bom { &bytes[2..] } else { bytes };
        let units: Vec<u16> = slice
            .as_chunks::<2>()
            .0
            .iter()
            .map(|&pair| u16::from_le_bytes(pair))
            .collect();
        String::from_utf16_lossy(&units)
            .trim_matches('\0')
            .to_string()
    } else {
        String::from_utf8_lossy(bytes)
            .trim_matches('\0')
            .to_string()
    }
}

/// Parses `wsl -l -v` output into structured distro entries.
pub fn parse_wsl_distro_list(decoded: &str) -> Vec<WslDistro> {
    let mut distros = Vec::new();
    for line in decoded.lines().skip(1) {
        let cleaned = line.trim().trim_start_matches('*').trim();
        if cleaned.is_empty() {
            continue;
        }
        let parts: Vec<&str> = cleaned.split_whitespace().collect();
        if parts.len() >= 3 {
            let name = parts[0].to_string();
            let state = parts[1].to_string();
            let version = parts.last().and_then(|v| v.parse::<u8>().ok()).unwrap_or(0);
            distros.push(WslDistro {
                name,
                state,
                version,
            });
        }
    }
    distros
}

/// Returns true if a distro name is usable for WSwift (ignores Docker Desktop internal distros).
pub fn is_usable_distro(name: &str) -> bool {
    let lower = name.trim().to_ascii_lowercase();
    !lower.is_empty() && !IGNORED_DISTROS.contains(&lower.as_str())
}

/// Picks the best usable WSL distro:
/// 1. Ignores `docker-desktop` and `docker-desktop-data`.
/// 2. Prefers `Ubuntu*` (WSL2 before WSL1).
/// 3. Otherwise picks the first usable distro (WSL2 before WSL1).
pub fn pick_usable_distro(distros: &[WslDistro]) -> Option<String> {
    let usable: Vec<&WslDistro> = distros
        .iter()
        .filter(|d| is_usable_distro(&d.name))
        .collect();

    if usable.is_empty() {
        return None;
    }

    let is_ubuntu = |d: &&WslDistro| d.name.to_ascii_lowercase().starts_with("ubuntu");

    usable
        .iter()
        .find(|d| is_ubuntu(d) && d.version == 2)
        .or_else(|| usable.iter().find(|d| is_ubuntu(d)))
        .or_else(|| usable.iter().find(|d| d.version == 2))
        .or_else(|| usable.first())
        .map(|d| d.name.clone())
}

/// Parsed `wsl --version` kernel info.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct WslVersionInfo {
    pub wsl_version: Option<String>,
    pub kernel_version: String,
    pub supports_usb: bool,
}

/// Parses `wsl --version` output and checks whether the Linux kernel is >= 5.10.60 (USBIPD support).
pub fn parse_wsl_version(decoded: &str) -> Option<WslVersionInfo> {
    let mut wsl_version: Option<String> = None;
    let mut kernel_version: Option<String> = None;

    for line in decoded.lines() {
        let trimmed = line.trim();
        let lower = trimmed.to_ascii_lowercase();
        if let Some((_, val)) = trimmed.split_once(':') {
            let value = val.trim();
            if lower.starts_with("wsl version") {
                wsl_version = Some(value.to_string());
            } else if lower.starts_with("kernel version") {
                kernel_version = Some(value.to_string());
            }
        }
    }

    let kernel = kernel_version?;
    let numeric_prefix = kernel.split('-').next().unwrap_or(&kernel);
    let mut nums = numeric_prefix
        .split('.')
        .filter_map(|p| p.parse::<u32>().ok());
    let major = nums.next().unwrap_or(0);
    let minor = nums.next().unwrap_or(0);
    let patch = nums.next().unwrap_or(0);

    let supports_usb = (major, minor, patch) >= (5, 10, 60);

    Some(WslVersionInfo {
        wsl_version,
        kernel_version: kernel,
        supports_usb,
    })
}

/// Parses `usbipd list` connected devices section and flags Apple devices (VID `05ac`).
pub fn parse_usbipd_devices(stdout: &str) -> Vec<UsbipDevice> {
    let mut devices = Vec::new();
    let mut in_connected = false;

    for line in stdout.lines() {
        let trimmed = line.trim();
        if trimmed.eq_ignore_ascii_case("Connected:") {
            in_connected = true;
            continue;
        }
        if trimmed.eq_ignore_ascii_case("Persisted:") {
            break;
        }
        if !in_connected || trimmed.is_empty() || trimmed.to_ascii_uppercase().starts_with("BUSID")
        {
            continue;
        }

        let parts: Vec<&str> = trimmed.split_whitespace().collect();
        if parts.len() < 4 {
            continue;
        }

        let busid = parts[0];
        if validate_busid(busid).is_err() {
            continue;
        }

        let vid_pid = parts[1];
        let (device, state) = if parts.len() >= 5
            && parts[parts.len() - 2].eq_ignore_ascii_case("Not")
            && parts[parts.len() - 1].eq_ignore_ascii_case("shared")
        {
            (parts[2..parts.len() - 2].join(" "), "Not shared")
        } else {
            (parts[2..parts.len() - 1].join(" "), parts[parts.len() - 1])
        };
        let is_apple = vid_pid.to_ascii_lowercase().starts_with("05ac:");

        devices.push(UsbipDevice {
            busid: busid.to_string(),
            vid_pid: vid_pid.to_string(),
            device,
            state: state.to_string(),
            is_apple,
        });
    }

    devices
}

/// Strips the Windows verbatim prefix (`\\?\`) added by `std::fs::canonicalize`,
/// via the `dunce` crate (see `services::paths`). Converts `\\?\UNC\server\share`
/// back to `\\server\share` so UNC checks catch it cleanly.
pub fn strip_verbatim_prefix(path: &str) -> String {
    crate::services::paths::clean_path_str(path)
}

/// Converts a Windows drive path (e.g. `\\?\C:\Users\me\OneDrive\My App`) to a WSL mount path
/// (`/mnt/c/Users/me/OneDrive/My App`). Rejects UNC/network paths with a clear error.
pub fn windows_to_wsl_path(windows_path: &str) -> Result<String, AppError> {
    let cleaned = strip_verbatim_prefix(windows_path);

    if cleaned.is_empty() {
        return Err(AppError::new(
            "INVALID_PATH",
            "Cannot convert an empty path to a WSL path.",
        ));
    }

    if cleaned.starts_with(r"\\") || cleaned.starts_with("//") {
        return Err(AppError::new(
            "UNC_PATH_UNSUPPORTED",
            format!(
                "Network/UNC path '{cleaned}' is not supported by WSL. Choose a local folder on a drive like C:\\."
            ),
        ));
    }

    let bytes = cleaned.as_bytes();
    if bytes.len() >= 3
        && bytes[0].is_ascii_alphabetic()
        && bytes[1] == b':'
        && (bytes[2] == b'\\' || bytes[2] == b'/')
    {
        let drive = (bytes[0] as char).to_ascii_lowercase();
        let rest = cleaned[3..].replace('\\', "/");
        return Ok(format!("/mnt/{drive}/{rest}"));
    }

    if cleaned.starts_with("/mnt/") {
        return Ok(cleaned);
    }

    Err(AppError::new(
        "INVALID_PATH",
        format!(
            "Could not convert '{cleaned}' into a WSL path. Expected a local Windows drive path like C:\\folder."
        ),
    )
    .with_raw(windows_path.to_string()))
}

/// Converts a Windows path for WSL by preferring `wsl -d <distro> -e wslpath -a -u <path>`
/// and falling back to manual conversion (`windows_to_wsl_path`).
pub async fn convert_windows_path_for_wsl(
    distro: Option<&str>,
    windows_path: &str,
) -> Result<String, AppError> {
    let cleaned = strip_verbatim_prefix(windows_path);

    if cleaned.starts_with(r"\\") || cleaned.starts_with("//") {
        return Err(AppError::new(
            "UNC_PATH_UNSUPPORTED",
            format!(
                "Network/UNC path '{cleaned}' is not supported by WSL. Choose a local folder on a drive like C:\\."
            ),
        ));
    }

    if let Some(d) = distro {
        let mut cmd = Command::new("wsl");
        cmd.args(["-d", d, "-e", "wslpath", "-a", "-u", &cleaned])
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .stdin(Stdio::null());
        #[cfg(windows)]
        cmd.creation_flags(CREATE_NO_WINDOW);

        if let Ok(output) = cmd.output().await {
            if output.status.success() {
                let converted = decode_wsl_output(&output.stdout).trim().to_string();
                if !converted.is_empty() {
                    return Ok(converted);
                }
            }
        }
    }

    windows_to_wsl_path(&cleaned)
}

#[tauri::command]
pub async fn convert_to_wsl_path(
    wsl_state: State<'_, WslState>,
    path: String,
) -> Result<String, AppError> {
    let distro = wsl_state.get_target();
    convert_windows_path_for_wsl(distro.as_deref(), &path).await
}

#[tauri::command]
pub fn get_target_wsl_distro(wsl_state: State<'_, WslState>) -> Result<Option<String>, AppError> {
    Ok(wsl_state.get_target())
}

#[tauri::command]
pub fn get_target_wsl_user(wsl_state: State<'_, WslState>) -> Result<Option<String>, AppError> {
    Ok(wsl_state.get_user())
}

#[tauri::command]
pub fn set_target_wsl_user(
    db: State<'_, Database>,
    wsl_state: State<'_, WslState>,
    username: String,
) -> Result<String, AppError> {
    let valid = validate_linux_username(&username)?;
    wsl_state.set_user(Some(valid.clone()));
    let _ = db.set_setting(SETTING_WSL_USER, &valid);
    Ok(valid)
}

/// Sets the target WSL distro (Settings page dropdown): validates it is a
/// usable distro, updates in-memory state, and persists to SQLite.
#[tauri::command]
pub fn set_target_wsl_distro(
    db: State<'_, Database>,
    wsl_state: State<'_, WslState>,
    distro: String,
) -> Result<String, AppError> {
    let trimmed = distro.trim().to_string();
    if trimmed.is_empty() || !is_usable_distro(&trimmed) {
        return Err(AppError::new(
            "INVALID_DISTRO",
            "Please choose a usable Ubuntu WSL distro (docker-desktop cannot be used for builds).",
        ));
    }
    wsl_state.set_target(Some(trimmed.clone()));
    let _ = db.set_setting(SETTING_WSL_DISTRO, &trimmed);
    Ok(trimmed)
}

async fn run_wsl_root_args(distro: &str, args: &[&str]) -> Result<(), AppError> {
    let mut full_args: Vec<&str> = vec!["-d", distro, "-u", "root", "--"];
    full_args.extend_from_slice(args);

    let mut cmd = Command::new("wsl");
    cmd.args(&full_args)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .stdin(Stdio::null());

    #[cfg(windows)]
    cmd.creation_flags(CREATE_NO_WINDOW);

    let output = cmd.output().await.map_err(|err| {
        AppError::new("WSL_USER_FAILED", "Could not run command inside WSL.")
            .with_raw(err.to_string())
    })?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr).to_string();
        return Err(
            AppError::new("WSL_USER_FAILED", "Failed to configure Linux user in WSL.")
                .with_raw(stderr),
        );
    }

    Ok(())
}

#[tauri::command]
pub async fn create_wsl_user(
    db: State<'_, Database>,
    wsl_state: State<'_, WslState>,
    distro: String,
    username: String,
) -> Result<String, AppError> {
    let valid_user = validate_linux_username(&username)?;
    let target_distro = distro.trim().to_string();
    if target_distro.is_empty() || !is_usable_distro(&target_distro) {
        return Err(AppError::new(
            "INVALID_DISTRO",
            "Please install and select a usable Ubuntu WSL distro first.",
        ));
    }

    // Create user if it doesn't already exist (passed strictly via args arrays).
    let id_check = Command::new("wsl")
        .args([
            "-d",
            &target_distro,
            "-u",
            "root",
            "--",
            "id",
            "-u",
            &valid_user,
        ])
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status()
        .await;

    let user_exists = id_check.map(|s| s.success()).unwrap_or(false);
    if !user_exists {
        run_wsl_root_args(
            &target_distro,
            &[
                "useradd",
                "-m",
                "-s",
                "/bin/bash",
                "-G",
                "sudo",
                &valid_user,
            ],
        )
        .await?;
    }

    // Passwordless local dev account + NOPASSWD sudoers entry.
    run_wsl_root_args(&target_distro, &["passwd", "-d", &valid_user]).await?;

    let sudoers_content = format!("{valid_user} ALL=(ALL) NOPASSWD:ALL\n");
    let sudoers_path = format!("/etc/sudoers.d/{valid_user}");
    run_wsl_root_args(
        &target_distro,
        &[
            "python3",
            "-c",
            "import os, sys; p, c = sys.argv[1], sys.argv[2]; open(p, 'w').write(c); os.chmod(p, 0o440)",
            &sudoers_path,
            &sudoers_content,
        ],
    )
    .await?;

    // Write /etc/wsl.conf [user] default=<name>, preserving any existing [boot] section.
    run_wsl_root_args(
        &target_distro,
        &[
            "python3",
            "-c",
            "import configparser, sys; u = sys.argv[1]; cfg = configparser.ConfigParser(); cfg.read('/etc/wsl.conf'); cfg['user'] = {'default': u}; open('/etc/wsl.conf', 'w').write(''.join(f'[{s}]\\n' + ''.join(f'{k}={v}\\n' for k,v in cfg[s].items()) + '\\n' for s in cfg.sections()))",
            &valid_user,
        ],
    )
    .await?;

    // Terminate distro so new default user takes effect cleanly.
    let mut term_cmd = Command::new("wsl");
    term_cmd
        .args(["--terminate", &target_distro])
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    #[cfg(windows)]
    term_cmd.creation_flags(CREATE_NO_WINDOW);
    let _ = term_cmd.status().await;

    wsl_state.set_target(Some(target_distro.clone()));
    wsl_state.set_user(Some(valid_user.clone()));
    let _ = db.set_setting(SETTING_WSL_DISTRO, &target_distro);
    let _ = db.set_setting(SETTING_WSL_USER, &valid_user);

    Ok(valid_user)
}

/// Resolves `usbipd.exe` using the standard Windows install location when not yet on PATH.
pub fn resolve_usbipd_path() -> String {
    #[cfg(windows)]
    if let Ok(program_files) = std::env::var("ProgramFiles") {
        let candidate = std::path::PathBuf::from(program_files)
            .join("usbipd-win")
            .join("usbipd.exe");
        if candidate.exists() {
            return crate::services::paths::clean_path_str(&candidate.to_string_lossy());
        }
    }
    "usbipd".to_string()
}

#[tauri::command]
pub async fn list_usbipd_devices() -> Result<Vec<UsbipDevice>, AppError> {
    let mut cmd = Command::new(resolve_usbipd_path());
    cmd.args(["list"])
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .stdin(Stdio::null());

    #[cfg(windows)]
    cmd.creation_flags(CREATE_NO_WINDOW);

    let output = cmd.output().await.map_err(|err| {
        AppError::new(
            "USBIPD_MISSING",
            "usbipd-win is not installed or not on PATH.",
        )
        .with_raw(err.to_string())
    })?;

    if !output.status.success() {
        return Err(AppError::new(
            "USBIPD_LIST_FAILED",
            "Could not list USB devices via usbipd.",
        )
        .with_raw(String::from_utf8_lossy(&output.stderr).to_string()));
    }

    Ok(parse_usbipd_devices(&String::from_utf8_lossy(
        &output.stdout,
    )))
}

#[tauri::command]
pub async fn attach_usbipd_device(busid: String) -> Result<String, AppError> {
    let valid_busid = validate_busid(&busid)?;

    let mut cmd = Command::new(resolve_usbipd_path());
    cmd.args(["attach", "--wsl", "--busid", &valid_busid])
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .stdin(Stdio::null());

    #[cfg(windows)]
    cmd.creation_flags(CREATE_NO_WINDOW);

    let output = cmd.output().await.map_err(|err| {
        AppError::new("USBIPD_ATTACH_FAILED", "Could not attach device to WSL.")
            .with_raw(err.to_string())
    })?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr).to_string();
        return Err(AppError::new(
            "USBIPD_ATTACH_FAILED",
            "Could not attach that USB device to WSL. Bind it as Admin first if it isn't Shared.",
        )
        .with_raw(stderr));
    }

    Ok(format!("Attached {valid_busid} to WSL."))
}

#[cfg(test)]
mod tests {
    use super::{
        decode_wsl_output, parse_usbipd_devices, parse_wsl_distro_list, parse_wsl_version,
        pick_usable_distro, validate_busid, validate_linux_username, windows_to_wsl_path,
        WslDistro,
    };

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
    fn validates_linux_usernames() {
        assert_eq!(validate_linux_username("jojin").unwrap(), "jojin");
        assert_eq!(validate_linux_username("_dev-01").unwrap(), "_dev-01");
        assert_eq!(validate_linux_username("a").unwrap(), "a");

        assert!(validate_linux_username("").is_err());
        assert!(validate_linux_username("Root").is_err());
        assert!(validate_linux_username("1user").is_err());
        assert!(validate_linux_username("bad user").is_err());
        assert!(validate_linux_username("bad;rm").is_err());
        assert!(validate_linux_username(&"a".repeat(32)).is_err());
    }

    #[test]
    fn validates_usbipd_busids() {
        assert_eq!(validate_busid("2-4").unwrap(), "2-4");
        assert_eq!(validate_busid("1-3.2").unwrap(), "1-3.2");
        assert_eq!(validate_busid("3-1.4.2").unwrap(), "3-1.4.2");

        assert!(validate_busid("").is_err());
        assert!(validate_busid("2").is_err());
        assert!(validate_busid("2-").is_err());
        assert!(validate_busid("-4").is_err());
        assert!(validate_busid("2-4;echo").is_err());
        assert!(validate_busid("2-4.").is_err());
    }

    #[test]
    fn parses_usbipd_devices_highlighting_apple() {
        let sample = concat!(
            "Connected:\r\n",
            "BUSID  VID:PID    DEVICE                                                        STATE\r\n",
            "1-2    046d:c52b  Logitech USB Receiver                                         Not shared\r\n",
            "2-4    05ac:12a8  Apple Mobile Device USB Composite Device                      Shared\r\n",
            "\r\n",
            "Persisted:\r\n",
            "GUID                                  DEVICE\r\n",
            "99999999-aaaa-bbbb-cccc-1234567890ab  Old Device\r\n",
        );

        let devices = parse_usbipd_devices(sample);
        assert_eq!(devices.len(), 2);

        assert_eq!(devices[0].busid, "1-2");
        assert_eq!(devices[0].vid_pid, "046d:c52b");
        assert!(!devices[0].is_apple);
        assert_eq!(devices[0].device, "Logitech USB Receiver");
        assert_eq!(devices[0].state, "Not shared");

        assert_eq!(devices[1].busid, "2-4");
        assert_eq!(devices[1].vid_pid, "05ac:12a8");
        assert!(devices[1].is_apple);
        assert_eq!(
            devices[1].device,
            "Apple Mobile Device USB Composite Device"
        );
        assert_eq!(devices[1].state, "Shared");
    }

    #[test]
    fn parses_wsl_version_kernel_support() {
        let modern = concat!(
            "WSL version: 2.3.26.0\r\n",
            "Kernel version: 5.15.167.4-1\r\n",
            "WSLg version: 1.0.65\r\n",
        );
        let info = parse_wsl_version(modern).unwrap();
        assert_eq!(info.wsl_version.as_deref(), Some("2.3.26.0"));
        assert_eq!(info.kernel_version, "5.15.167.4-1");
        assert!(info.supports_usb);

        let old = "WSL version: 1.0.0.0\r\nKernel version: 5.4.72-microsoft-standard-WSL2\r\n";
        let old_info = parse_wsl_version(old).unwrap();
        assert!(!old_info.supports_usb);

        assert!(parse_wsl_version("Unrecognized output").is_none());
    }

    #[test]
    fn decodes_utf16le_without_bom() {
        let sample = "Default Distribution: Ubuntu\r\nDefault Version: 2\r\n";
        let bytes = to_utf16le(sample, false);
        assert_eq!(decode_wsl_output(&bytes), sample);
    }

    #[test]
    fn decodes_utf16le_with_bom() {
        let sample = "  NAME      STATE           VERSION\r\n* Ubuntu    Running         2\r\n";
        let bytes = to_utf16le(sample, true);
        assert_eq!(decode_wsl_output(&bytes), sample);
    }

    #[test]
    fn decodes_utf8_fallback() {
        let sample = b"WSL is not installed.";
        assert_eq!(decode_wsl_output(sample), "WSL is not installed.");
    }

    #[test]
    fn decodes_empty_bytes() {
        assert_eq!(decode_wsl_output(&[]), "");
    }

    #[test]
    fn picks_none_when_only_docker_desktop_present() {
        let distros = vec![
            WslDistro {
                name: "docker-desktop".into(),
                state: "Stopped".into(),
                version: 2,
            },
            WslDistro {
                name: "docker-desktop-data".into(),
                state: "Stopped".into(),
                version: 2,
            },
        ];
        assert_eq!(pick_usable_distro(&distros), None);
    }

    #[test]
    fn picks_ubuntu_when_present() {
        let distros = vec![
            WslDistro {
                name: "docker-desktop".into(),
                state: "Stopped".into(),
                version: 2,
            },
            WslDistro {
                name: "Ubuntu".into(),
                state: "Running".into(),
                version: 2,
            },
        ];
        assert_eq!(pick_usable_distro(&distros).as_deref(), Some("Ubuntu"));
    }

    #[test]
    fn picks_ubuntu_over_other_distros_in_multiple_list() {
        let sample = concat!(
            "  NAME                   STATE           VERSION\r\n",
            "* docker-desktop         Stopped         2\r\n",
            "  Debian                 Stopped         2\r\n",
            "  Ubuntu-24.04           Stopped         2\r\n",
        );
        let parsed = parse_wsl_distro_list(sample);
        assert_eq!(parsed.len(), 3);
        assert_eq!(pick_usable_distro(&parsed).as_deref(), Some("Ubuntu-24.04"));
    }

    #[test]
    fn picks_first_usable_when_no_ubuntu() {
        let distros = vec![
            WslDistro {
                name: "docker-desktop".into(),
                state: "Stopped".into(),
                version: 2,
            },
            WslDistro {
                name: "Debian".into(),
                state: "Stopped".into(),
                version: 2,
            },
            WslDistro {
                name: "Arch".into(),
                state: "Stopped".into(),
                version: 2,
            },
        ];
        assert_eq!(pick_usable_distro(&distros).as_deref(), Some("Debian"));
    }

    #[test]
    fn picks_none_for_empty_list() {
        assert_eq!(pick_usable_distro(&[]), None);
    }

    #[test]
    fn converts_windows_path_to_wsl_mnt() {
        assert_eq!(
            windows_to_wsl_path(r"C:\Users\jojin\Downloads\Xcode_16.xip").unwrap(),
            "/mnt/c/Users/jojin/Downloads/Xcode_16.xip"
        );
        // Verbatim prefix added by std::fs::canonicalize + spaces (e.g. OneDrive)
        assert_eq!(
            windows_to_wsl_path(r"\\?\C:\Users\jojin\OneDrive\Desktop\My App").unwrap(),
            "/mnt/c/Users/jojin/OneDrive/Desktop/My App"
        );
        // Lowercase drive letter + spaces
        assert_eq!(
            windows_to_wsl_path(r"d:\Swift Projects\Demo").unwrap(),
            "/mnt/d/Swift Projects/Demo"
        );
        // Forward slashes
        assert_eq!(
            windows_to_wsl_path("D:/SDKs/Xcode.xip").unwrap(),
            "/mnt/d/SDKs/Xcode.xip"
        );
        // UNC / network paths rejected with clear message
        let unc_err = windows_to_wsl_path(r"\\server\share\proj").unwrap_err();
        assert_eq!(unc_err.code, "UNC_PATH_UNSUPPORTED");
        assert!(unc_err.message.contains("UNC"));

        let verbatim_unc = windows_to_wsl_path(r"\\?\UNC\server\share\proj").unwrap_err();
        assert_eq!(verbatim_unc.code, "UNC_PATH_UNSUPPORTED");

        let slash_unc = windows_to_wsl_path("//server/share/proj").unwrap_err();
        assert_eq!(slash_unc.code, "UNC_PATH_UNSUPPORTED");

        // Relative path rejected with actual input shown
        let rel_err = windows_to_wsl_path("relative/path.xip").unwrap_err();
        assert!(rel_err.message.contains("relative/path.xip"));
    }
}
