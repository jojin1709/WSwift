---
description: Phase 2 - Environment Doctor and first-run wizard
---

Use the `env-doctor-checks` skill.

1. Build the check engine in Rust.
2. Build the Doctor dashboard cards (status pill, detail, fix button), an overall health bar, and "Re-check all".
3. Build a first-run setup wizard covering: WSL install, Swift in WSL, usbmuxd, USBIPD bind/attach helper, xtool install, and the manual Xcode.xip step (button opens Apple's download page, then a file picker for the .xip, then `xtool sdk install` with live logs).
4. Unit-test UTF-16 decoding of `wsl --status`.
