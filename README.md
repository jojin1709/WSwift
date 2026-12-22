<p align="center">
  <img src="src-tauri/icons/app-icon.svg" width="120" height="120" alt="WSwift Logo" />
</p>

<h1 align="center">WSwift</h1>

<p align="center"><em>Write Swift. Ship iOS &amp; Windows apps. No Mac required.</em></p>

<p align="center"><em>A Windows 10/11 desktop command center built with Tauri v2, Rust, React 19, TypeScript &amp; Tailwind CSS.</em></p>

<p align="center">
  <a href="https://github.com/jojin1709/WSwift"><img src="https://img.shields.io/badge/Platform-Windows%2010%2F11-0078D6?style=flat-square&logo=windows&logoColor=white" alt="Windows 10/11"></a>
  <a href="https://v2.tauri.app"><img src="https://img.shields.io/badge/Built%20with-Tauri%20v2-24C8DB?style=flat-square&logo=tauri&logoColor=white" alt="Built with Tauri v2"></a>
  <a href="https://www.rust-lang.org"><img src="https://img.shields.io/badge/Backend-Rust-F59E0B?style=flat-square&logo=rust&logoColor=white" alt="Rust"></a>
  <a href="https://react.dev"><img src="https://img.shields.io/badge/Frontend-React%2019%20%2B%20TS-38BDF8?style=flat-square&logo=react&logoColor=white" alt="React 19 + TypeScript"></a>
  <br>
  <a href="https://github.com/jojin1709/WSwift"><img src="https://img.shields.io/github/stars/jojin1709/WSwift?style=social" alt="GitHub stars"></a>
  <a href="https://github.com/sponsors/jojin1709"><img src="https://img.shields.io/github/sponsors/jojin1709?style=social&label=Sponsor" alt="GitHub Sponsors"></a>
</p>

<p align="center">Tauri v2 + Rust · xterm.js live logs · WSL2 + xtool iOS builds · Cloud Mac via GitHub Actions</p>

<p align="center">
  <a href="docs/ARCHITECTURE.md">Architecture</a> ·
  <a href="docs/UI_SPEC.md">UI Spec</a> ·
  <a href="https://github.com/jojin1709/WSwift/issues">Issues</a>
</p>

<p align="center">Made in India 🇮🇳 by <a href="https://github.com/jojin1709">JOJIN JOHN</a> · <a href="https://github.com/sponsors/jojin1709">❤️ Sponsor me</a> · <a href="https://www.linkedin.com/in/jojin-john/">LinkedIn</a></p>

<sub>WSwift requires a one-time manual <code>Xcode.xip</code> download from Apple for local iOS builds via <code>xtool</code>. Free Apple ID builds expire after 7 days. SwiftUI does not run natively on Windows.</sub>

---

## Why WSwift

- **Obsidian Amber Command Center** — Frameless dark desktop window (`#0B0D11` with `#F59E0B` amber accents), custom titlebar, collapsible log drawer, and keyboard-first navigation.
- **Batched Async Process Streaming** — `tokio::process` runner with `CREATE_NO_WINDOW` (no console flashes), strict executable allowlist, batched `run:log` / `run:exit` events (50ms or 50 lines), and Windows process-tree cancellation (`taskkill /T /F /PID`).
- **Live xterm.js Log Drawer** — Full ANSI color output, `@xterm/addon-fit`, drag-resize handle, per-run tabs, **Clear**, **Copy**, **Wrap**, **Auto-scroll lock**, and **Cancel**.
- **Parallel Environment Doctor** — Runs 10 prerequisite checks in parallel with 8s timeouts (Windows Swift, VS C++ Build Tools via `vswhere`, UTF-16LE `wsl --status`, WSL distros, Swift in WSL, `usbmuxd`, `usbipd`, `xtool`, iOS SDK, and GitHub token in Windows Credential Manager).
- **Guided 4-Step Setup Wizard** — Walks through WSL2 &amp; Ubuntu, Swift &amp; `usbmuxd`, USBIPD iPhone passthrough, and `xtool` + manual `Xcode.xip` selection with live log streaming and upfront UAC explanations.
- **Security by Default** — No shell string interpolation (`Command::new` + args arrays only), strict Tauri v2 capability permissions, strict CSP (no remote scripts), and no stored Apple ID passwords or 2FA codes.

---

## Reality Checks

| Target | How It Works | Honest Limits |
| --- | --- | --- |
| **iOS (Local)** | `xtool` inside **WSL2** (SwiftPM apps only, no `.xcodeproj`) | Needs Swift toolchain in WSL, `usbmuxd`, `usbipd-win`, and a one-time manual `Xcode.xip` download from Apple. Free Apple ID builds expire after **7 days**. |
| **Windows (Local)** | Native Swift toolchain + VS C++ Build Tools | Plain Swift packages/console/Win32 only. **SwiftUI does not run natively on Windows.** |
| **iOS (Cloud Mac)** | GitHub Actions `macos` runner *(Phase 5)* | Device-installable `.ipa` requires signing certificates; otherwise produces a simulator/unsigned artifact. |

---

## Development Status

| Phase | Scope | Status |
| --- | --- | --- |
| **Phase 0** | Tauri v2 scaffold, Obsidian Amber UI shell, frameless titlebar, strict CSP, `ARCHITECTURE.md` | Done |
| **Phase 1** | Async Rust process runner, `useRun` hook, xterm.js log drawer, Vitest tests | Done |
| **Phase 2** | Environment Doctor (10 parallel checks, UTF-16LE decoding, unit tests) &amp; 4-step Setup Wizard | Done |
| **Phase 3** | Projects manager, SQLite persistence &amp; file watcher | Planned |
| **Phase 4** | Local build &amp; real iPhone install via `xtool` | Planned |
| **Phase 5** | Cloud Mac builds via GitHub Actions | Planned |
| **Phase 6** | Polish, packaging &amp; release | Planned |

---

## Local Development

```powershell
# Make sure Cargo is on PATH (e.g. %USERPROFILE%\.cargo\bin)
npm install
npm run tauri dev
```

### Verification Commands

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

> **System Requirements:** Windows 10 or 11 (64-bit), Node.js, and Rust (`stable-x86_64-pc-windows-msvc`, pinned in `src-tauri/rust-toolchain.toml`).

---

## Keyboard Shortcuts

| Shortcut | Action |
| --- | --- |
| `Ctrl+K` | Open command palette *(planned)* |
| `` Ctrl+` `` | Toggle bottom log drawer |
| `Ctrl+B` | Toggle right status sidebar |

---

## Architecture

```mermaid
flowchart LR
    UI["React 19 + TS + Tailwind v4<br/>(src/app, src/features, src/hooks)"] --> IPC["Typed IPC Wrapper<br/>(src/lib/tauri.ts)"]
    IPC --> CMD["Tauri v2 Commands<br/>(doctor, process, wsl, project, github)"]
    CMD --> SVC["Rust Services<br/>(runner, watcher, errors, db)"]
    SVC --> SYS["Allowlisted Tools<br/>(swift, wsl, xtool, git, code, vswhere, usbipd)"]
    CMD --> KEY["Windows Credential Manager<br/>(keyring)"]
```

| Directory | Responsibility |
| --- | --- |
| [`src/app`](src/app) | Frameless titlebar, left nav rail, right status sidebar, and xterm.js log drawer. |
| [`src/features/doctor`](src/features/doctor) | Environment Doctor card grid, health bar, admin modal, and 4-step Setup Wizard. |
| [`src/hooks`](src/hooks) | `useRun` streaming listener hook (+ Vitest tests) and `useShortcuts`. |
| [`src/lib/tauri.ts`](src/lib/tauri.ts) | Single typed boundary for all Tauri `invoke`, `listen`, dialog, opener, and window APIs. |
| [`src-tauri/src/commands`](src-tauri/src/commands) | `doctor`, `process`, `wsl`, `project`, and `github` command handlers. |
| [`src-tauri/src/services`](src-tauri/src/services) | Async process runner with batching &amp; tree kill, plus stubs for `watcher`, `errors`, and `db`. |

---

## Credits &amp; Acknowledgements

WSwift stands on the shoulders of these awesome open-source projects and communities:

- **[xtool](https://github.com/xtool-org/xtool)** — Cross-platform iOS build &amp; deployment CLI that makes building SwiftPM iOS apps on Linux/WSL2 possible.
- **[Swift](https://www.swift.org)** &amp; **[swiftly](https://github.com/swiftlang/swiftly)** — The Swift language, toolchain, and official Linux version manager.
- **[usbipd-win](https://github.com/dorssel/usbipd-win)** — USB/IP passthrough from Windows to WSL2 for connecting physical iPhones.
- **[libimobiledevice](https://libimobiledevice.org)** &amp; **`usbmuxd`** — Open-source Apple device communication stack on Linux.
- **[Tauri v2](https://v2.tauri.app)** &amp; **[Rust](https://www.rust-lang.org)** — Lightweight, secure desktop app shell and async backend.
- **[xterm.js](https://xtermjs.org)** — Live ANSI terminal output in the bottom log drawer.
- **[React 19](https://react.dev)**, **[Vite](https://vite.dev)**, **[Tailwind CSS](https://tailwindcss.com)** &amp; **[Lucide Icons](https://lucide.dev)** — UI stack and iconography.
- **Microsoft WSL2** &amp; **Ubuntu** — Linux environment on Windows.

---

## Sponsors

<p align="center">
  <strong>WSwift</strong> is built by an independent developer. If it helps your workflow or saves you time, consider sponsoring development.<br>
  Your support helps cover code-signing certificates, testing hardware, and new features.
</p>

<p align="center">
  <a href="https://github.com/sponsors/jojin1709"><img src="https://img.shields.io/badge/Sponsor_on_GitHub-%E2%9D%A4-db61a2?style=for-the-badge&logo=githubsponsors&logoColor=white" alt="Sponsor on GitHub"></a>
  <a href="https://buymeacoffee.com/jojin1709"><img src="https://img.shields.io/badge/Buy_me_a_coffee-%E2%98%95-FFDD00?style=for-the-badge&logo=buymeacoffee&logoColor=black" alt="Buy me a coffee"></a>
</p>

---

<p align="center">
  <sub>Developed by <strong>JOJIN JOHN</strong> · <a href="mailto:jojinn1709@gmail.com">jojinn1709@gmail.com</a> · Independent project, not affiliated with Apple Inc. or Microsoft Corporation.</sub>
</p>
