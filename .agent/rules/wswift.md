# WSwift: Project Rules

WSwift is a Windows 10/11 desktop command center (Tauri v2 + Rust + React 19 + TS + Vite + Tailwind) for writing Swift and building/shipping iOS and Windows apps without a Mac.
Author credit: JOJIN JOHN.

## Hard facts (do not contradict)
- iOS builds on Windows = xtool inside WSL2 (SwiftPM apps only, no .xcodeproj). Needs Swift 6.4 toolchain in WSL, usbmuxd, USBIPD passthrough for the iPhone, and a one-time Xcode.xip from Apple (user downloads it manually after Apple ID login).
- Free Apple ID builds expire after 7 days. Show this in the UI.
- SwiftUI does NOT run natively on Windows. "Run on Windows" = plain Swift packages/console/Win32 only.
- Cloud Mac build = GitHub Actions macos runner. Device-installable IPA needs signing certs; otherwise produce a simulator/unsigned artifact and label it honestly.
- `wsl --status` prints UTF-16LE on Windows. Decode it properly.

## Architecture
- src-tauri/src: commands/ (doctor, process, project, github, wsl), services/ (runner, watcher, errors, db), models/, lib.rs, main.rs
- src/: app/, components/, features/ (doctor, build, devices, cloud, editor, projects), hooks/, lib/ (tauri.ts typed invoke/listen wrappers), styles/
- All Tauri commands return Result<T, AppError> with a serializable AppError.
- Frontend never calls shell directly. Only typed wrappers in src/lib/tauri.ts.

## Security (non-negotiable)
- Never build commands by string interpolation. Use Command::new + args array. Allowlist the executables (swift, wsl, xtool, git, code).
- Validate every path: canonicalize, must be inside a user-registered project root.
- Never store or log Apple ID passwords or 2FA codes. xtool login runs in an interactive PTY terminal the user types into.
- GitHub token stored in Windows Credential Manager (keyring crate), never in SQLite or plain files.
- Tauri v2 capabilities: minimum permissions only, no wildcard fs/shell scopes.
- Strict CSP. No remote scripts.

## Process streaming
- tokio::process with piped stdout/stderr, one task per stream, emit batched lines (flush every 50ms or 50 lines) as Tauri events: run:log {runId, stream, line}, run:exit {runId, code}.
- Support cancel (kill process tree) and concurrent runs keyed by runId.
- Windows: use CREATE_NO_WINDOW so no console flashes.

## Quality bar
- TypeScript strict, no `any`. Rust: clippy clean, cargo fmt.
- Every async UI action has loading, success and error states.
- Every error shown goes through the Error Translator before raw text.
- After each milestone: run `cargo check`, `cargo clippy`, `npm run build`, and fix everything before reporting done.
- Small commits, one feature each. Do not refactor unrelated files.
