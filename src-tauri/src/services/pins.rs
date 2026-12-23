// SPDX-License-Identifier: AGPL-3.0-only
//! Pinned download versions + SHA-256 checksums for the Setup Wizard
//! installers (security review H3). The wizard scripts in
//! `services/runner.rs` download these exact artifacts to a temp file,
//! verify the SHA-256, and only then execute/install — a mismatch fails
//! the step with a `WSWIFT_CHECKSUM_MISMATCH` marker (see Error Translator).
//!
//! HOW TO UPDATE (do not guess values):
//! 1. swiftly: check the current stable at
//!    https://www.swift.org/install/linux/swiftly/ (versioned tarball:
//!    `https://download.swift.org/swiftly/linux/swiftly-<ver>-<arch>.tar.gz`;
//!    swift.org also publishes a PGP `.sig` per tarball). Download both
//!    arch tarballs over HTTPS and record their SHA-256 (`sha256sum`).
//! 2. xtool: check https://github.com/xtool-org/xtool/releases/latest
//!    (or `GET https://api.github.com/repos/xtool-org/xtool/releases/latest`);
//!    each AppImage asset carries an official `sha256:` digest — copy those.
//! 3. Update the constants below, rebuild, and re-run the wizard steps on a
//!    clean distro to confirm the pins verify.
//!
//! Pinned 2026-12-22: swiftly 1.2.0, xtool 1.26.0.

/// swiftly release downloaded from download.swift.org.
pub const SWIFTLY_VERSION: &str = "1.2.0";
pub const SWIFTLY_SHA256_X86_64: &str =
    "0b26b568811404374c7d7f07276b6aad4145db5d1893a45f307de6a94ca8d9c3";
pub const SWIFTLY_SHA256_AARCH64: &str =
    "590d855e03807791f1b84aab77471bf7e31f9e3b22151972526077da296ecf96";

/// xtool release downloaded from GitHub (official asset digests).
pub const XTOOL_VERSION: &str = "1.26.0";
pub const XTOOL_SHA256_X86_64: &str =
    "1db531d39dcc96e18d7365b990f4803b896b20bbb5c2b4c9aac4da860460f26d";
pub const XTOOL_SHA256_AARCH64: &str =
    "81075219339d1dc766dee6f1317bfd2713db6c2ea1642bf6e26943491a0f7616";

#[cfg(test)]
mod tests {
    use super::*;

    fn is_sha256(s: &str) -> bool {
        s.len() == 64
            && s.bytes()
                .all(|b| b.is_ascii_hexdigit() && !b.is_ascii_uppercase())
    }

    #[test]
    fn pins_are_well_formed() {
        for pin in [
            SWIFTLY_SHA256_X86_64,
            SWIFTLY_SHA256_AARCH64,
            XTOOL_SHA256_X86_64,
            XTOOL_SHA256_AARCH64,
        ] {
            assert!(is_sha256(pin), "not a lowercase sha256: {pin}");
        }
        assert!(!SWIFTLY_VERSION.is_empty() && !XTOOL_VERSION.is_empty());
        assert_ne!(SWIFTLY_SHA256_X86_64, SWIFTLY_SHA256_AARCH64);
        assert_ne!(XTOOL_SHA256_X86_64, XTOOL_SHA256_AARCH64);
    }
}
