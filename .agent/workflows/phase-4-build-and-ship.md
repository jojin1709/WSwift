---
description: Phase 4 - Run on Windows, Install on iPhone, error translator wiring
---

1. Run on Windows: `swift build` / `swift run`, streamed logs.
2. Install on iPhone: detect device, run `xtool dev` inside WSL, interactive Apple ID login in an embedded PTY terminal (never store credentials), live device logs.
3. Cancel support and run history.
4. Wire the `swift-error-translator` skill into every failed run with a "Fix it" panel.
5. Show the 7-day free Apple ID expiry note on the Install flow.
