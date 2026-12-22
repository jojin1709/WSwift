//! WSL2 helpers including UTF-16LE output decoding and path conversion.

use crate::models::AppError;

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

#[cfg(test)]
mod tests {
    use super::{decode_wsl_output, windows_to_wsl_path};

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
