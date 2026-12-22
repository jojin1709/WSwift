---
description: Phase 1 - process runner and xterm log drawer
---

Use the `tauri-process-streaming` skill.

1. Implement `start_run` / `cancel_run` and the batched `run:log` / `run:exit` events.
2. Build the xterm.js bottom log drawer: fit addon, resize handle, clear, copy, ANSI colors, auto-scroll lock, tabs per run.
3. Prove it with `ping`.
4. Add Vitest tests for the `useRun` hook.
