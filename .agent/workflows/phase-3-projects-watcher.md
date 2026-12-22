---
description: Phase 3 - projects, templates, watcher, quick editor
---

1. SQLite (rusqlite) for projects and run history.
2. Templates: iOS SwiftUI app (xtool new layout, SwiftPM) and Windows console Swift package.
3. Folder watcher with `notify` (debounced) showing a "file saved" activity feed.
4. Buttons: Open in VS Code, Open folder, Open quick editor (Monaco with Swift syntax, save, dirty indicator).
5. Validate every project path (canonicalize, registered roots only).
