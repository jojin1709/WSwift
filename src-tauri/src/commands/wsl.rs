//! WSL2 helpers including UTF-16LE output decoding, distro targeting, and path conversion.

use std::sync::RwLock;

use tauri::State;

use crate::models::AppError;

/// Distros managed by Docker Desktop that must never be targeted for Swift/iOS builds.
const IGNORED_DISTROS: &[&str] = &["docker-desktop", "docker-desktop-data"];

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct WslDistro {
    pub name: String,
    pub state: String,
    pub version: u8,
}

/// Shared app state storing the selected usable WSL distro name.
#[derive(Default)]
pub struct WslState {
    target_distro: RwLock<Option<String>>,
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
}

/// Decodes raw bytes emitted by `wsl.exe` on Windows.
///
/// `wsl --status` and `wsl -l -v` typically emit UTF-16LE (with or without BOM).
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

/// Converts a Windows drive path (e.g. `C:\Users\me\Xcode.xip`) to a WSL mount path (`/mnt/c/Users/me/Xcode.xip`).
pub fn windows_to_wsl_path(windows_path: &str) -> Result<String, AppError> {
    let trimmed = windows_path.trim().trim_matches('"');
    let bytes = trimmed.as_bytes();
    if bytes.len() >= 3 && bytes[1] == b':' && (bytes[2] == b'\\' || bytes[2] == b'/') {
        let drive = (bytes[0] as char).to_ascii_lowercase();
        let rest = trimmed[3..].replace('\\', "/");
        return Ok(format!("/mnt/{drive}/{rest}"));
    }

    if trimmed.starts_with("/mnt/") {
        return Ok(trimmed.to_string());
    }

    Err(AppError::new(
        "INVALID_PATH",
        "Could not convert that file path into a WSL path.",
    )
    .with_raw(trimmed.to_string()))
}

#[tauri::command]
pub fn convert_to_wsl_path(path: String) -> Result<String, AppError> {
    windows_to_wsl_path(&path)
}

#[tauri::command]
pub fn get_target_wsl_distro(wsl_state: State<'_, WslState>) -> Result<Option<String>, AppError> {
    Ok(wsl_state.get_target())
}

#[cfg(test)]
mod tests {
    use super::{
        decode_wsl_output, parse_wsl_distro_list, pick_usable_distro, windows_to_wsl_path,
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
        assert_eq!(
            windows_to_wsl_path("D:/SDKs/Xcode.xip").unwrap(),
            "/mnt/d/SDKs/Xcode.xip"
        );
        assert!(windows_to_wsl_path("relative/path.xip").is_err());
    }
}
