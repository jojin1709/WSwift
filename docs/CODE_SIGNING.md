# Code signing & auto-updates

WSwift currently ships **unsigned** installers: SmartScreen shows
"Windows protected your PC" on first run (**More info → Run anyway** only
if the file came from the official release page). This document is what
changes that.

## 1. Authenticode (removes the SmartScreen warning)

1. Buy an **OV or EV code-signing certificate** (EV skips SmartScreen
   reputation warm-up) from a CA such as DigiCert, Sectigo, or SSL.com
   (they verify your identity; ~$200–$500/year).
2. Install the certificate (or its hardware token) on the build machine.
3. Configure signing in `src-tauri/tauri.conf.json` under
   `bundle.windows` with `signCommand`
   (e.g. `signtool sign /fd SHA256 /tr http://timestamp.digicert.com /td SHA256 /n "JOJIN JOHN" %1`)
   or `certificateThumbprint` + `timestampUrl`.
4. Add the certificate/password as GitHub Actions secrets and set them in
   the release workflow environment.

Unsigned releases stay fully functional; signing is only about warnings
and trust.

## 2. Auto-updater signing key (already configured)

The Tauri updater verifies each update with an Ed25519 keypair:

- **Public key**: `plugins.updater.pubkey` in
  `src-tauri/tauri.conf.json` (safe to commit).
- **Private key**: never in the repo. It lives in the build environment as
  the GitHub Actions secret `TAURI_SIGNING_PRIVATE_KEY` (and
  `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`). A local copy for testing is at
  `%APPDATA%\com.jojin.wswift\updater.key` on this PC.

The release workflow builds `createUpdaterArtifacts` (`.exe.sig`) and
publishes `latest.json` next to the installer, which is what installed
apps poll at
`https://github.com/jojin1709/WSwift/releases/latest/download/latest.json`.

**If the key is lost, existing installs cannot accept updates** and a
fresh key must be shipped with a new installer. Back it up securely.

## 3. How updates work in the app

Settings → About → **Check for updates** asks GitHub for `latest.json`,
verifies the signature with the public key, downloads the installer,
and offers **Install & restart** (Tauri updater, passive install mode).
