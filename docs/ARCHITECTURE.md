# WSwift Architecture

WSwift is a Windows 10/11 desktop command center (Tauri v2 + Rust + React 19 + TypeScript + Vite + Tailwind CSS) for writing Swift and building/shipping iOS and Windows apps without a Mac.

Author: **JOJIN JOHN**

---

## 1. Folder Layout

```text
WSWIFT/
├── docs/
│   └── ARCHITECTURE.md          # This document
├── src/                         # React 19 + TypeScript frontend
│   ├── app/                     # App shell, navigation state, layout
│   │   ├── App.tsx
│   │   ├── Titlebar.tsx         # Custom 36px frameless titlebar
│   │   ├── Rail.tsx             # 64px left navigation rail
│   │   ├── Sidebar.tsx          # 300px right bento status sidebar
│   │   └── LogDrawer.tsx        # Collapsible, resizable bottom log drawer
│   ├── components/              # Reusable UI primitives
│   ├── features/                # Feature modules
│   │   ├── doctor/              # Environment Doctor checks & fixes
│   │   ├── build/               # Local Windows & iOS (xtool/WSL) builds
│   │   ├── devices/             # Connected iPhone & USBIPD management
│   │   ├── cloud/               # GitHub Actions Cloud Mac builds
│   │   ├── editor/              # Swift editor / VS Code integration
│   │   └── projects/            # Project management & file watcher
│   ├── hooks/                   # Shared React hooks (shortcuts, window state, etc.)
│   ├── lib/
│   │   └── tauri.ts             # ONLY place calling Tauri invoke/listen/window APIs
│   ├── styles/
│   │   └── global.css           # Tailwind v4 theme tokens & base styles
│   └── main.tsx                 # React entry point
├── src-tauri/                   # Tauri v2 + Rust backend
│   ├── capabilities/
│   │   └── default.json         # Minimum required Tauri v2 window permissions
│   ├── icons/                   # App icons (PNG / ICO / ICNS)
│   ├── src/
│   │   ├── commands/            # Tauri #[tauri::command] handlers
│   │   │   ├── mod.rs
│   │   │   ├── doctor.rs        # Environment diagnostics (WSL, Swift, xtool, USBIPD)
│   │   │   ├── process.rs       # Start/cancel streamed processes
│   │   │   ├── project.rs       # Registered project CRUD & validation
│   │   │   ├── github.rs        # Cloud Mac workflow triggers & keyring token
│   │   │   └── wsl.rs           # WSL2 helpers (UTF-16LE decoding for `wsl --status`)
│   │   ├── services/            # Core backend services
│   │   │   ├── mod.rs
│   │   │   ├── runner.rs        # tokio::process spawner, allowlist, batched events
│   │   │   ├── watcher.rs       # File system watcher for registered project roots
│   │   │   ├── errors.rs        # Error Translator (plain-English cause & fix steps)
│   │   │   └── db.rs            # Local SQLite persistence (no secrets)
│   │   ├── models/              # Shared serde structs & AppError
│   │   │   └── mod.rs
│   │   ├── lib.rs               # Tauri builder, command registration, state setup
│   │   └── main.rs              # Windows subsystem entry point
│   ├── Cargo.toml
│   ├── build.rs
│   └── tauri.conf.json          # Frameless window, strict CSP, bundle config
├── index.html
├── package.json
├── tsconfig.json
└── vite.config.ts
```

---

## 2. Shared Types

All Tauri commands return `Result<T, AppError>` where `AppError` is serializable across the IPC boundary.

### `AppError`

| Field     | Type              | Description                                                      |
| --------- | ----------------- | ---------------------------------------------------------------- |
| `code`    | `string`          | Stable machine-readable error code (e.g. `WSL_MISSING`, `IO`)   |
| `message` | `string`          | Plain-English summary suitable for the UI                        |
| `raw`     | `string \| null`  | Optional raw stderr/output for "Show raw" and "Copy for AI"      |
| `steps`   | `string[]`        | Optional numbered fix steps from the Error Translator            |

### `RunLogEvent` (`run:log`)

| Field    | Type                   | Description                                  |
| -------- | ---------------------- | -------------------------------------------- |
| `runId`  | `string`               | Unique run identifier                        |
| `stream` | `"stdout" \| "stderr"` | Output stream source                         |
| `lines`  | `string[]`             | Batched lines (flushed every 50ms or 50 lines)|

### `RunExitEvent` (`run:exit`)

| Field   | Type             | Description                              |
| ------- | ---------------- | ---------------------------------------- |
| `runId` | `string`         | Unique run identifier                    |
| `code`  | `number \| null` | Process exit code (`null` if terminated) |

---

## 3. Event Names

| Event       | Direction         | Payload        | Purpose                                     |
| ----------- | ----------------- | -------------- | ------------------------------------------- |
| `run:log`   | Rust -> Frontend  | `RunLogEvent`  | Batched stdout/stderr lines from a process  |
| `run:exit`  | Rust -> Frontend  | `RunExitEvent` | Process completion or cancellation notice   |

---

## 4. Security Boundaries

- **Frontend isolation**: The frontend never invokes shell commands directly; all IPC goes through typed wrappers in `src/lib/tauri.ts`.
- **Command execution**: Rust uses `Command::new` with explicit argument arrays only (no string interpolation). Executables are allowlisted (`swift`, `wsl`, `xtool`, `git`, `code`).
- **Path validation**: All user/project paths are canonicalized and checked to reside inside a registered project root.
- **Secrets**: Never store or log Apple ID passwords or 2FA codes. GitHub tokens are stored only in Windows Credential Manager via `keyring`, never in SQLite or plain files.
- **Window permissions**: `src-tauri/capabilities/default.json` grants only the minimum core window permissions needed for the custom titlebar (`minimize`, `maximize`, `unmaximize`, `toggle-maximize`, `close`, `is-maximized`, `start-dragging`).
- **CSP**: Strict Content Security Policy in `tauri.conf.json` with no remote scripts.
