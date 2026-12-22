# WSwift

Windows 10/11 desktop command center (Tauri v2 + Rust + React 19 + TypeScript + Vite + Tailwind CSS) for writing Swift and building/shipping iOS and Windows apps without a Mac.

**Developer:** JOJIN JOHN

## Reality checks
- iOS builds on Windows run through `xtool` inside **WSL2** (SwiftPM apps only, no `.xcodeproj`).
- `xtool` requires a one-time `Xcode.xip` downloaded manually from Apple after signing in with an Apple ID.
- Free Apple ID builds expire after **7 days**.
- SwiftUI does **not** run natively on Windows. "Run on Windows" supports plain Swift packages/console/Win32 only.
- Cloud Mac builds use GitHub Actions macOS runners. Device-installable IPAs require signing certificates; otherwise builds produce a simulator/unsigned artifact.

## Current progress
- **Phase 0**: Tauri v2 scaffold, Obsidian Amber UI shell, frameless custom titlebar, strict CSP, and `docs/ARCHITECTURE.md`.
- **Phase 1**: Async Rust process runner (`start_run` / `cancel_run`, `CREATE_NO_WINDOW`, batched `run:log` & `run:exit`, tree kill), `useRun` hook, xterm.js log drawer, and Vitest tests.
- **Phase 2**: Parallel Environment Doctor (10 checks, UTF-16LE `wsl --status` decoding, unit tests) and 4-step first-run Setup Wizard.

## Local development

```powershell
# Make sure Cargo is on PATH (e.g. %USERPROFILE%\.cargo\bin)
npm install
npm run tauri dev
```

### Verification commands

```powershell
cd src-tauri
cargo fmt --check
cargo check
cargo clippy -- -D warnings
cargo test

cd ..
npm run build
npm test
```

## Documentation
- [Architecture](docs/ARCHITECTURE.md)
- [UI Spec](docs/UI_SPEC.md)
