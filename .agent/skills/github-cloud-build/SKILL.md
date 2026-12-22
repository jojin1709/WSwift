---
name: github-cloud-build
description: Inject workflow, dispatch, poll, download artifacts via GitHub API
---

Write `.github/workflows/wswift-ios.yml` (workflow_dispatch + push to a `wswift/**` branch). Use reqwest with the token from the keyring.

Flow: ensure repo -> commit workflow -> dispatch -> poll run every 5s with backoff -> list artifacts -> download zip to the project's /build folder -> notify.

Handle:
- rate limits
- private-repo macOS minute cost warning
- missing signing secrets (explain in the UI, never fail silently)

Label artifacts honestly: signed device IPA vs unsigned/simulator build.
