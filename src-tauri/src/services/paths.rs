// SPDX-License-Identifier: AGPL-3.0-only
//! Windows path hygiene: strip the `\\?\` verbatim prefix that
//! `std::fs::canonicalize` adds, before a path is stored in SQLite or
//! passed to a child process (`git`, `code`, `explorer`, `swift`, `wsl`, ...).
//!
//! Tools like git reject or mishandle verbatim paths, so every path that
//! leaves this module must go through [`clean_path`] / [`clean_path_str`] /
//! [`canonical_clean`]. All three delegate to the `dunce` crate.

use std::path::{Path, PathBuf};

/// Returns `path` with any Windows verbatim prefix (`\\?\`, `\\?\UNC\`)
/// removed, without touching the filesystem.
pub fn clean_path(path: &Path) -> PathBuf {
    let simplified = dunce::simplified(path).to_path_buf();
    // dunce strips the drive-letter verbatim form, but leaves
    // `\\?\UNC\server\share` untouched; normalize it to `\\server\share`.
    let lossy = simplified.to_string_lossy();
    if let Some(rest) = lossy.strip_prefix(r"\\?\UNC\") {
        return PathBuf::from(format!(r"\\{rest}"));
    }
    simplified
}

/// String form of [`clean_path`], for paths stored as text (SQLite rows,
/// JSON payloads). Surrounding quotes/whitespace are trimmed first so a
/// quoted canonicalized path still cleans correctly.
pub fn clean_path_str(path: &str) -> String {
    let trimmed = path.trim().trim_matches('"');
    clean_path(Path::new(trimmed))
        .to_string_lossy()
        .into_owned()
}

/// `std::fs::canonicalize` equivalent whose result already has the verbatim
/// prefix stripped (via `dunce::canonicalize`).
pub fn canonical_clean(path: &Path) -> std::io::Result<PathBuf> {
    dunce::canonicalize(path)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn leaves_plain_paths_unchanged() {
        assert_eq!(
            clean_path_str(r"C:\Users\jojin\OneDrive\Desktop\My App"),
            r"C:\Users\jojin\OneDrive\Desktop\My App"
        );
        assert_eq!(clean_path_str("relative/proj"), "relative/proj");
    }

    #[cfg(windows)]
    #[test]
    fn strips_verbatim_drive_prefix() {
        assert_eq!(
            clean_path_str(r"\\?\C:\Users\jojin\OneDrive\Desktop\My App"),
            r"C:\Users\jojin\OneDrive\Desktop\My App"
        );
        assert_eq!(
            clean_path(Path::new(r"\\?\D:\Swift Projects\Demo")),
            PathBuf::from(r"D:\Swift Projects\Demo")
        );
    }

    #[cfg(windows)]
    #[test]
    fn strips_verbatim_unc_prefix() {
        assert_eq!(
            clean_path_str(r"\\?\UNC\server\share\proj"),
            r"\\server\share\proj"
        );
    }

    #[cfg(windows)]
    #[test]
    fn trims_quotes_before_cleaning() {
        assert_eq!(clean_path_str(r#""\\?\C:\proj""#), r"C:\proj");
    }
}
