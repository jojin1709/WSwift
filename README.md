<p align="center">
  <img src="src-tauri/icons/icon.png" width="120" height="120" alt="WSwift Logo" />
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

<p align="center">Tauri v2 + Rust Â· xterm.js live logs Â· WSL2 + xtool iOS builds Â· Cloud Mac via GitHub Actions</p>

<p align="center">
  <a href="docs/ARCHITECTURE.md">Architecture</a> Â·
  <a href="docs/UI_SPEC.md">UI Spec</a> Â·
  <a href="https://github.com/jojin1709/WSwift/issues">Issues</a>
</p>

<p align="center">Made in India ðŸ‡®ðŸ‡³ by <a href="https://github.com/jojin1709">JOJIN JOHN</a> Â· <a href="https://github.com/sponsors/jojin1709">â¤ï¸ Sponsor me</a> Â· <a href="https://www.linkedin.com/in/jojin-john/">LinkedIn</a></p>

<sub>WSwift requires a one-time manual <code>Xcode.xip</code> download from Apple for local iOS builds via <code>xtool</code>. Free Apple ID builds expire after 7 days. SwiftUI does not run natively on Windows.</sub>

---

## Why WSwift

- **Obsidian Amber Command Center** â€” Frameless dark desktop window (`#0B0D11` with `#F59E0B` amber accents), custom titlebar, collapsible log drawer, and keyboard-first navigation.
- **Batched Async Process Streaming** â€” `tokio::process` runner with `CREATE_NO_WINDOW` (no console flashes), strict executable allowlist, batched `run:log` / `run:exit` events (50ms or 50 lines), and Windows process-tree cancellation (`taskkill /T /F /PID`).
- **Live xterm.js Log Drawer** â€” Full ANSI color output, `@xterm/addon-fit`, drag-resize handle, per-run tabs, **Clear**, **Copy**, **Wrap**, **Auto-scroll lock**, and **Cancel**.
- **Parallel Environment Doctor** â€” Runs 11 prerequisite checks in parallel with 8s timeouts (Windows Swift, VS C++ Build Tools via `vswhere`, UTF-16LE `wsl --status`, WSL kernel USB check, WSL distros, Swift 6.4 in WSL, `usbmuxd`, `usbipd`, `xtool`, iOS SDK, and GitHub token in Windows Credential Manager).
- **Guided 4-Step Setup Wizard** â€” Walks through Ubuntu-24.04 &amp; user setup, Swift 6.4 (`swiftly`), USBIPD iPhone passthrough, and `xtool` + manual `Xcode.xip` selection with live logs, elapsed timers, and upfront UAC explanations.
- **Projects, Watcher &amp; Quick Editor** â€” Local SQLite (`rusqlite`) project registry, `xtool new` / `swift package init` templates, debounced `notify` file watcher (`project:file-changed`), and an offline lazy-loaded Monaco Swift editor (`Ctrl+S` save, dirty dot).
- **Local iOS Builds (unsigned IPA)** â€” `xtool dev build --ipa` runs inside WSL from a structured run kind (no arbitrary argv), streams into the log drawer with a clickable **Problems** list (file:line:col â†’ opens the editor at that line), and copies the IPA into `<project>/build/local/`. Installing on an iPhone is still pending, and an unsigned IPA needs **AltStore or Sideloadly** to get onto a phone.
- **Cloud Preview (Simulator screenshots)** â€” builds your app for the iPhone Simulator on a GitHub macOS runner, launches it, and records a screenshot + a short video you can view on the in-app Preview page (last 5 previews kept per project). The preview is a **screenshot and video, not interactive**: it takes about **3 minutes** and uses macOS runner minutes (**10x** on private repos; free on public ones).
- **Cloud Mac Builds (GitHub Actions)** â€” Stores your PAT in Windows Credential Manager (`keyring`), links or creates a private repo, commits `.github/workflows/wswift-ios.yml` (`macos-latest` + `xtool dev build --ipa`), dispatches, polls every 5s with backoff, and safely extracts `unsigned-ios-ipa` into `&lt;project&gt;/build/`.
- **Security by Default** â€” No shell string interpolation (`Command::new` + args arrays only), strict Tauri v2 capability permissions, strict CSP (no remote scripts), and no stored Apple ID passwords or 2FA codes.

---

## Reality Checks

| Target | How It Works | Honest Limits |
| --- | --- | --- |
| **iOS (Local)** | `xtool` inside **WSL2** (SwiftPM apps only, no `.xcodeproj`) â€” local unsigned builds **work today** (`xtool dev build --ipa`) | Needs Swift in WSL and a one-time manual `Xcode.xip` from Apple. **Installing on an iPhone is still pending**: it needs a device, Apple ID signing, `usbmuxd` and `usbipd-win`. Free Apple ID builds expire after **7 days**, and an unsigned IPA must be signed with **AltStore or Sideloadly** before it can be installed. |
| **Windows (Local)** | Native Swift toolchain + VS C++ Build Tools | Plain Swift packages/console/Win32 only. **SwiftUI does not run natively on Windows.** |
| **Cloud Preview** | GitHub Actions `macos-latest` + iOS Simulator (`xtool dev build --triple arm64-apple-ios-simulator`, then `simctl`) | Screenshot + video only (**not interactive**), ~3 minutes, macOS runner minutes (10x on private repos). No Apple ID needed. |
| **iOS (Cloud Mac)** | GitHub Actions `macos-latest` runner (`xtool dev build --ipa`) | Private repos use a **10x macOS minute multiplier**; public repos are free. Produces an **unsigned `.ipa`** unless signing secrets are configured. |

---

## Installation

**From the installer (Windows 10/11 64-bit):**

1. Download [`WSwift_0.3.0_x64-setup.exe`](https://github.com/jojin1709/WSwift/releases/latest/download/WSwift_0.3.0_x64-setup.exe) directly, or browse all versions on the [GitHub Releases page](https://github.com/jojin1709/WSwift/releases). Optionally verify the download against the release's `SHA256SUMS.txt`:

   ```powershell
   Get-FileHash .\WSwift_0.3.0_x64-setup.exe -Algorithm SHA256
   # compare the hash (lowercase) with the line for WSwift_0.3.0_x64-setup.exe in SHA256SUMS.txt
   ```
2. Run it â€” it installs per-user (no administrator needed), creates a Start Menu shortcut called **WSwift**, and installs the Microsoft Edge WebView2 runtime via Microsoft's bootstrapper if your PC doesn't already have it (needs internet on a clean machine).
3. The installer is currently **unsigned** (no code-signing certificate yet), so Windows SmartScreen may say â€œWindows protected your PCâ€ â€” click **More info â†’ Run anyway** if you downloaded it from the official releases page.

**From source:** install Node.js and Rust (`stable-x86_64-pc-windows-msvc`), then:

```powershell
npm ci
npm run tauri dev    # development
npm run tauri build  # production NSIS installer into src-tauri/target/release/bundle/nsis/
```

---

## Download Trust Model (Setup Wizard)

The Setup Wizard downloads two tools inside WSL and executes them, so both are **pinned and verified before anything runs**:

| Tool | Pinned version | Source | Verification |
| --- | --- | --- | --- |
| swiftly | `1.2.0` | `download.swift.org/swiftly/linux/swiftly-1.2.0-<arch>.tar.gz` | SHA-256 pinned in `src-tauri/src/services/pins.rs`, checked with `sha256sum -c` semantics in the install script; mismatch aborts with a clear error and installs nothing |
| xtool | `1.26.0` | `github.com/xtool-org/xtool/releases/download/1.26.0/xtool-<arch>.AppImage` | Official GitHub asset SHA-256 digests, verified on a `.part` temp file before it is moved into `~/.local/bin` |

- Downloads are HTTPS-only (`curl --proto '=https'`), to temp files, and are **never executed before verification**.
- `apt` steps run as WSL root but install only distro-signed packages from Ubuntu's repositories.
- To update a pin: follow the â€œHOW TO UPDATEâ€ comment at the top of `pins.rs` (release pages + `sha256sum` of the official artifacts), update the constants, and re-run the wizard step on a clean distro.
- Residual trust: TLS to swift.org/GitHub, the pinned hashes themselves, and Ubuntu's archive signing keys. swift.org also publishes PGP signatures for the swiftly tarball; WSwift pins SHA-256 instead because the wizard runs non-interactively.

---

## Security

- **Structured runs only:** the frontend sends a run *kind* (e.g. â€œinstall swiftlyâ€, â€œbind USB device 2-4â€), never a program/argv/cwd â€” Rust builds the command itself, validates every parameter (username, busid, repo, project), and only runs project builds inside registered project folders.
- **Tight Tauri surface:** minimum capabilities, no shell/fs plugins, strict CSP (`script-src 'self'`), and the external-link opener is restricted to an exact host allowlist (github.com, swift.org, xcodereleases.com, developer.apple.com, â€¦).
- **Secrets:** the GitHub token lives only in Windows Credential Manager â€” never in SQLite, argv, logs, or the frontend. Git credentials are passed via a one-shot env var to a single git process with hooks disabled, and all git error output is redacted before it reaches the UI, history, or â€œCopy for AI helpâ€.
- **Downloads:** wizard installers are version-pinned and SHA-256-verified before execution (see [Download Trust Model](#download-trust-model-setup-wizard)); cloud artifacts are size-capped, symlink-checked, and extracted under a fixed filename.
- Full audit trail, findings, and accepted risks: [`docs/SECURITY_REVIEW.md`](docs/SECURITY_REVIEW.md). Accepted by design: the passwordless dev user inside the local WSL distro (see the review for reasoning).

---

## Development Status

| Phase | Scope | Status |
| --- | --- | --- |
| **Phase 0** | Tauri v2 scaffold, Obsidian Amber UI shell, frameless titlebar, strict CSP, `ARCHITECTURE.md` | Done |
| **Phase 1** | Async Rust process runner, `useRun` hook, xterm.js log drawer, Vitest tests | Done |
| **Phase 2** | Environment Doctor (11 parallel checks, UTF-16LE decoding, unit tests) &amp; 4-step Setup Wizard | Done |
| **Phase 3** | Projects manager, SQLite persistence, debounced file watcher &amp; lazy-loaded Monaco editor | Done |
| **Phase 4** | Local unsigned iOS build via `xtool` in WSL (Done) Â· real iPhone install (needs device + Apple ID signing) | In progress |
| **Phase 5** | Cloud Mac builds via GitHub Actions (PAT auth, workflow inject, poll, artifact unzip) | Done |
| **Phase 6** | Command palette, Error Translator, toasts &amp; run history, Settings/Devices pages, security hardening (6c), release prep: NSIS installer, CI + release workflows (6d) | Done |

---

## Local Development

```powershell
# Make sure Cargo is on PATH (e.g. %USERPROFILE%\.cargo\bin)
npm ci
npm run tauri dev
```

### Verification Commands

```powershell
cd src-tauri
cargo fmt --check
cargo check
cargo clippy -- -D warnings
cargo test
cargo audit   # optional locally (cargo install cargo-audit); CI runs it

cd ..
npm run build
npm test
npm audit
```

The same checks run in GitHub Actions on every push/PR (`.github/workflows/ci.yml`, Windows), and pushing a `v*` tag builds the NSIS installer and publishes a GitHub Release (`.github/workflows/release.yml`).

> **System Requirements:** Windows 10 or 11 (64-bit), Node.js, and Rust (`stable-x86_64-pc-windows-msvc`, pinned in `src-tauri/rust-toolchain.toml`).

---

## Keyboard Shortcuts

| Shortcut | Action |
| --- | --- |
| `Ctrl+K` | Open command palette (â†‘/â†“ + Enter navigation) |
| `` Ctrl+` `` | Toggle bottom log drawer |
| `Ctrl+B` | Toggle right status sidebar |
| `Ctrl+S` | Save current file in Quick Editor |
| `?` | Show keyboard shortcuts help |

---

## Architecture

```mermaid
flowchart LR
    UI["React 19 + TS + Tailwind v4<br/>(src/app, src/features, src/hooks)"] --> IPC["Typed IPC Wrapper<br/>(src/lib/tauri.ts)"]
    IPC --> CMD["Tauri v2 Commands<br/>(doctor, process, wsl, project, github)"]
    CMD --> SVC["Rust Services<br/>(runner, watcher, errors, db)"]
    SVC --> SYS["Structured run kinds<br/>(swift, wsl, xtool, git, code, vswhere, usbipd)"]
    CMD --> KEY["Windows Credential Manager<br/>(keyring)"]
```

| Directory | Responsibility |
| --- | --- |
| [`src/app`](src/app) | Frameless titlebar, left nav rail, right status sidebar, and xterm.js log drawer. |
| [`src/features/doctor`](src/features/doctor) | Environment Doctor card grid, health bar, hero strip, activity feed &amp; Setup Wizard. |
| [`src/features/projects`](src/features/projects) | Projects page, New Project modal (`xtool new` / `swift package init`) &amp; actions. |
| [`src/features/editor`](src/features/editor) | Offline lazy-loaded Monaco quick editor with Swift highlighting &amp; `Ctrl+S` save. |
| [`src/features/cloud`](src/features/cloud) | Cloud Mac GitHub Actions page (PAT auth, repo link, live steps, artifact download). |
| [`src/hooks`](src/hooks) | `useRun` streaming listener hook (+ Vitest tests) and `useShortcuts`. |
| [`src/lib/tauri.ts`](src/lib/tauri.ts) | Single typed boundary for all Tauri `invoke`, `listen`, dialog, opener, and window APIs. |
| [`src-tauri/src/commands`](src-tauri/src/commands) | `doctor`, `process`, `wsl`, `project`, and `github` command handlers. |
| [`src-tauri/src/services`](src-tauri/src/services) | Async process runner (UTF-16LE/CR streaming &amp; tree kill), SQLite `db`, and `notify` `watcher`. |

---

## Credits &amp; Acknowledgements

WSwift stands on the shoulders of these awesome open-source projects and communities:

- **[xtool](https://github.com/xtool-org/xtool)** â€” Cross-platform iOS build &amp; deployment CLI that makes building SwiftPM iOS apps on Linux/WSL2 possible.
- **[Swift](https://www.swift.org)** &amp; **[swiftly](https://github.com/swiftlang/swiftly)** â€” The Swift language, toolchain, and official Linux version manager.
- **[usbipd-win](https://github.com/dorssel/usbipd-win)** â€” USB/IP passthrough from Windows to WSL2 for connecting physical iPhones.
- **[libimobiledevice](https://libimobiledevice.org)** &amp; **`usbmuxd`** â€” Open-source Apple device communication stack on Linux.
- **[Tauri v2](https://v2.tauri.app)** &amp; **[Rust](https://www.rust-lang.org)** â€” Lightweight, secure desktop app shell and async backend.
- **[xterm.js](https://xtermjs.org)** &amp; **[Monaco Editor](https://microsoft.github.io/monaco-editor/)** â€” Live ANSI terminal output and offline Swift code editing.
- **[rusqlite](https://github.com/rusqlite/rusqlite)**, **[notify](https://github.com/notify-rs/notify)**, **[reqwest](https://github.com/seanmonstar/reqwest)** &amp; **[zip](https://github.com/zip-rs/zip2)** â€” Local SQLite DB, file watching, GitHub API client, and artifact extraction.
- **[React 19](https://react.dev)**, **[Vite](https://vite.dev)**, **[Tailwind CSS](https://tailwindcss.com)** &amp; **[Lucide Icons](https://lucide.dev)** â€” UI stack and iconography.
- **Microsoft WSL2** &amp; **Ubuntu** â€” Linux environment on Windows.

---

## Troubleshooting

WSwift's Error Translator turns raw tool output into plain English plus fix steps (the **Fix it** panel, with **Show raw** and **Copy for AI help**). The most common ones:

| What you see | What it means | Fix |
| --- | --- | --- |
| â€œWSL isn't available yetâ€ | Windows Subsystem for Linux isn't installed/working | Setup Wizard step 1 installs Ubuntu-24.04; or run `wsl --update` in PowerShell |
| â€œSwift isn't available yetâ€ / â€œxtool isn't installed in WSL yetâ€ | Toolchain missing inside WSL | Setup Wizard steps 2â€“4 (downloads are version-pinned + checksum-verified), then **Re-check all** on the Dashboard |
| â€œYour iPhone isn't visible to WSL yetâ€ | USB/IP passthrough isn't sharing the phone | Devices page checklist: plug in (data cable), Trust on the phone, **Bind** (UAC), **Attach to WSL**, confirm the usbmuxd Doctor check passes |
| â€œGitHub rejected your sign-inâ€ (401) | Token expired/revoked | Cloud page â†’ save a fresh token (see below) |
| â€œGitHub said no (403)â€ | Token missing scopes or rate-limited | Re-create the token with `repo` + `workflow` scopes; wait a few minutes if rate-limited |
| â€œThat GitHub repo already has commitsâ€ | Remote `main` has commits not in this project | Use a brand-new empty repo (no README/template) â€” WSwift never force-pushes |
| â€œDownload didn't match the expected checksumâ€ | A wizard download was corrupted/altered in transit | Run the wizard step again; if it persists, the pin in `services/pins.rs` may need updating â€” please report it |
| â€œPermission deniedâ€ | UAC not accepted, or a file is locked by OneDrive sync | Accept the UAC prompt; move the project to `C:\wswift-projects` |
| Something crashed | Rust panics go to `<app-data>/logs/panic.log`; UI crashes show a â€œSomething brokeâ€ screen | Settings â†’ **Open logs folder**; use **Copy details** on the crash screen and include it in your bug report |

---

## Screenshots

> Screenshot files are added later (contributions welcome). They live in
> [`docs/screenshots/`](docs/screenshots/) with these exact names. The image
> references are kept in an HTML comment until the files exist, so the README
> never shows broken images:
>
> <!--
> ![WSwift dashboard](docs/screenshots/dashboard.png)
> ![Environment Doctor](docs/screenshots/doctor.png)
> ![Projects](docs/screenshots/projects.png)
> ![Cloud Mac build](docs/screenshots/cloud-build.png)
> ![Build history](docs/screenshots/history.png)
> -->

| File | Shows |
| --- | --- |
| `dashboard.png` | Dashboard: hero strip, Environment Doctor health bar, activity feed |
| `doctor.png` | Doctor card grid with a failing check and its Fix-it panel |
| `projects.png` | Projects page with a registered SwiftPM project |
| `cloud-build.png` | Cloud Mac build running on GitHub Actions with live steps |
| `history.png` | Build history with filters and stored run logs |

---

## License

```
Copyright (C) 2026 JOJIN JOHN

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as published by
the Free Software Foundation, either version 3 of the License, or
(at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
GNU Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License
along with this program.  If not, see <https://www.gnu.org/licenses/>.
```

WSwift is **open source (AGPL-3.0)**: you are free to use, study, modify, and share it. If you distribute a modified version â€” or host one for others to use over a network â€” you must publish its complete source code under the AGPL-3.0 and keep the copyright notices intact. The full license text is in [`LICENSE`](LICENSE), and third-party dependency licenses are listed in [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md).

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
  <sub>Developed by <strong>JOJIN JOHN</strong> Â· <a href="mailto:jojinn1709@gmail.com">jojinn1709@gmail.com</a> Â· Independent project, not affiliated with Apple Inc. or Microsoft Corporation.</sub>
</p>
