---
name: env-doctor-checks
description: Detect Swift, VS Build Tools, WSL2, Ubuntu distro, Swift in WSL, usbmuxd, usbipd, xtool, Xcode SDK, GitHub auth
---

Each check returns `{id, title, status: ok|warn|missing|error, detail, fixAction?}`.

Checks:
1. `swift --version` (Windows)
2. vswhere for C++ build tools
3. `wsl --status` (decode UTF-16LE)
4. `wsl -l -v`
5. `wsl -e bash -lc "swift --version"`
6. usbmuxd presence in WSL
7. `usbipd list` (Windows)
8. `wsl -e bash -lc "xtool --version"`
9. xtool iOS SDK installed
10. GitHub token present

Rules:
- Run checks in parallel with 8s timeouts.
- Never throw: map every failure to a status.
- `fixAction` is an enum the UI renders as a button (OpenInstallGuide, RunWslInstall, OpenXcodeDownload, BindUsbip, ...).
- Anything needing admin must explain why and ask first.
