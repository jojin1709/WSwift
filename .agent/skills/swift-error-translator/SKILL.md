---
name: swift-error-translator
description: Convert swift/xtool/WSL/usbipd errors into plain-English fixes
---

Build a rule table in Rust: `regex -> {title, cause, fixSteps[], docsLink?}`. Keep raw text in a collapsible "Show raw".

Seed rules:
- cannot find 'X' in scope
- no such module
- missing return
- type mismatch
- SwiftUI not available on Windows
- xtool "no device found"
- usbmuxd not running
- provisioning/profile errors
- Apple ID auth failure
- 7-day expiry
- Xcode.xip missing
- WSL not installed
- usbipd not bound/attached
- GitHub 401/403/rate limit
- workflow not found

Unit-test every rule with a real sample string. Unknown errors fall back to a "Copy for AI help" button.
