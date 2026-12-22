---
name: tauri-process-streaming
description: Spawn and stream child processes from Tauri v2 to the React UI with cancel and batching
---

Use tokio::process::Command with piped stdout/stderr, BufReader lines, and a per-run id stored in a DashMap<String, Child>.

- Batch emits (50ms or 50 lines, whichever comes first).
- Emit `run:log` {runId, stream, line} and `run:exit` {runId, code}.
- Provide `start_run` and `cancel_run` (kill the tree via `taskkill /T /F /PID` on Windows).
- Set CREATE_NO_WINDOW on Windows.
- Frontend: a `useRun` hook subscribing with `listen()`, writing to xterm via `term.write`, cleaning up listeners on unmount.
- Test with `ping -n 5 127.0.0.1` before wiring swift/xtool.
