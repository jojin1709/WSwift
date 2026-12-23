# Changelog

All notable changes to WSwift are documented here, following
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/). WSwift is
**open source (AGPL-3.0)** — see `LICENSE`.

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
