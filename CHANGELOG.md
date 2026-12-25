# Changelog

All notable changes to WSwift are documented here, following
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/). WSwift is
**open source (AGPL-3.0)** — see `LICENSE`.

## [0.4.0] — 2026-12-25

Auto-updates actually work now, plus cloud signing and GitHub sign-in.

### Added

- **Auto-updater**: signed `latest.json` is published with every release, so
  Settings → About → **Check for updates** finds and installs new versions
  in-app, then restarts. A missing manifest (no signed
  release yet) is reported as "up to date" instead of an error.
- **GitHub device-flow sign-in**: sign in from the Cloud page with a one-time
  code (OAuth App client ID configured in Settings); the token still lives
  only in Windows Credential Manager.
- **Cloud signing secrets**: optionally upload an Apple `.p12` certificate +
  password and a provisioning profile to the repo's GitHub Actions secrets
  (sealed-box encrypted) so cloud builds can produce signed IPAs.
- **Build on Windows** button next to Run on Windows (Swift for Windows).
- In-editor create / rename / delete for project files.

### Changed

- Frontend toolchain refreshed: Vite 8, `@vitejs/plugin-react` 6,
  TypeScript 7, lucide-react 1.96; Rust deps refreshed (notify 9,
  rusqlite 0.44, base64 0.23). `npm audit` is clean (0 vulnerabilities).
- Website: WSwift-branded Pool header hero with links to the latest release.

### Fixed

- "Check for updates" no longer shows an error when no signed update
  manifest exists yet.
- Vite config no longer uses the deprecated `__dirname`.

## [0.3.0] — 2026-12-23

Cloud Preview: see your app's UI without a Mac, from a GitHub macOS runner.

### Added

- **Cloud Preview** (`wswift-preview.yml`): builds the SwiftPM app for the iOS
  Simulator on `macos-latest`, launches it with `simctl`, and uploads a
  screenshot + short screen recording (`simulator-preview` artifact).
- **Preview page** (rail camera icon): live run steps, in-app screenshot/video
  viewer, the commit and time of each preview, and the **last 5 previews kept**
  per project in `build/preview/` (older ones are pruned automatically).
- **Preview in cloud** buttons on the Dashboard, command palette and Build page,
  with cancel and run-history recording.
- Preview error translation (workflow not on GitHub yet, no preview artifact,
  simulator boot failure).

### Changed

- GitHub Actions updated to the latest majors (checkout v7, setup-node v7,
  upload-artifact v7, action-gh-release v3); CI uses the latest Node LTS and
  `package.json` declares an engines floor (`>=22`).

### Limits

- The preview is a screenshot + a short video, **not an interactive simulator**.
  It takes about **3 minutes** and uses macOS runner minutes (**10x** on
  private repos, free on public ones).

## [0.2.0] — 2026-12-23

Local iOS builds now work end-to-end on Windows (no Mac), plus reliability and
quality-of-life improvements.

### Added

- **Local iOS build in WSL** via xtool (`xtool dev build --ipa`) with a structured
  `RunKind::XtoolBuild` (no free-form argv), a Doctor-gated “Build iOS app locally”
  button on the Dashboard, Quick Actions, command palette and Build page, and the
  resulting IPA copied into `<project>/build/local/` with an “Open folder” toast.
- **Problems list**: Swift compiler diagnostics (`file:line:col: error: …`) parsed
  from the build log below the terminal; clicking one opens the Quick editor at
  that line (WSL `/mnt/c/...` paths converted back to Windows).
- **Persisted run logs**: the last 2000 lines (redacted) of every run are stored in
  the runs table and shown when reopening a past run; history is pruned to 30 days
  or 200 runs.
- **Editor crash recovery**: unsaved drafts autosave into the app data folder and
  offer “Restore unsaved changes” when a file is reopened (cleared on save).
- **Windows notifications** when a cloud or local build finishes while the window
  is unfocused (Settings toggle, default on).
- **SHA256SUMS.txt** generated and attached to every GitHub release.
- **Run on Windows** button for plain Swift packages when Swift for Windows is
  detected (otherwise an install-help link), using the existing
  `SwiftBuild`/`SwiftRun` kinds.
- **OneDrive pre-build warning** with a “Move project” helper: copies the project
  to `C:\wswift-projects` (skipping `.build`/xtool output), updates the project
  record, and leaves the old folder untouched.
- Branded NSIS installer sidebar/header images and WSwift installer icon.
- CI (`windows-latest`: build, tests, fmt, clippy, cargo audit) and a tag-driven
  release workflow.

### Fixed

- **Doctor iOS SDK check** now recognizes a real installed Darwin SDK
  (`xtool sdk status` / `swift sdk list`; the old `xtool sdk list` command never existed).
- `cargo audit` clean tree (zip 9, rusqlite 0.41 with patched SQLite).
- CI runs on Node 22 (jsdom/undici crashed on Node 20).

### Known limits

- Installing on a physical iPhone is still pending (needs a device, Xcode.xip,
  and Apple ID signing).
- Local and cloud builds produce **unsigned** IPAs; to put one on a phone you must
  sign it with AltStore or Sideloadly (or configure signing secrets for cloud builds).
- Free Apple ID builds expire after 7 days.

## [0.1.0] — 2026-12-23

First public release: a Windows 10/11 desktop command center for writing
Swift and building/shipping iOS and Windows apps without a Mac.

### Added

- Obsidian Amber frameless desktop UI (Tauri v2 + Rust + React 19) with
  custom titlebar, left rail, status sidebar, collapsible xterm.js log
  drawer, toasts, and keyboard-first navigation (`Ctrl+K` command palette
  with fuzzy search, `Ctrl+`` logs, `Ctrl+B` sidebar, `?` shortcuts help).
- Environment Doctor: 11 parallel prerequisite checks (Windows Swift,
  VS C++ Build Tools, WSL status/kernel/distros, Swift 6.4 in WSL,
  usbmuxd, USBIPD, xtool, iOS SDK, GitHub token) with a guided 4-step
  Setup Wizard (Ubuntu-24.04 + user, Swift 6.4 via swiftly, USBIPD iPhone
  passthrough, xtool + manual Xcode.xip).
- Projects manager with SQLite persistence, file watcher, and an offline
  Monaco quick editor; OneDrive-location warnings.
- Async streamed process runner (batched logs, cancellation, process-tree
  kill) — hardened in this release to structured run kinds built entirely
  in Rust (no free-form program/argv from the frontend).
- Cloud Mac builds via GitHub Actions (`macos-latest` + xtool): PAT stored
  only in Windows Credential Manager, workflow injection, dispatch/poll,
  signed-artifact download with size/symlink protections, **Download again
  / Open IPA folder / Cancel build**.
- Error Translator “Fix it” panels everywhere (plain-English cause,
  numbered steps, Show raw, Copy for AI help), persistent run history with
  a Build page (filters, Open logs), Settings page persisted in SQLite,
  full Devices page with connect-iPhone checklist.
- Security hardening pass (Phase 6c): structured run kinds, exact-host
  opener allowlist, pinned + SHA-256-verified wizard downloads
  (swiftly 1.2.0, xtool 1.26.0), hardened artifact downloads, redacted
  panic logging, React error boundary, single-instance enforcement.
- Production NSIS installer (per-user, WebView2 bootstrapper) and CI +
  release GitHub Actions workflows.

### Known limits (honest list)

- iPhone installs need a physical iPhone and a one-time manual
  `Xcode.xip` download from Apple; **free Apple ID builds expire after
  7 days** (use a secondary Apple ID).
- Cloud Mac builds produce an **unsigned `.ipa`** unless repo signing
  secrets are configured; private repos use a 10× macOS minute multiplier.
- “Run on Windows” is plain Swift packages/console/Win32 only —
  **SwiftUI does not run natively on Windows**.
- Windows 10/11 (64-bit) only. The installer is currently unsigned, so
  SmartScreen may warn on first run.
- The WSL dev user created by the wizard is passwordless with
  `NOPASSWD` sudo inside the throwaway distro (see
  `docs/SECURITY_REVIEW.md` for the accepted-risk reasoning).
