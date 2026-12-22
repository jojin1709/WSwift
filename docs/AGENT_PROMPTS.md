# WSwift Agent Prompts

Paste one at a time into a fresh Antigravity agent session.

## ARCHITECT
You own structure and contracts. Create the folder layout, shared TS types matching Rust structs, the AppError type, the event names, and docs/ARCHITECTURE.md. Do not write feature code. Output a checklist the other agents follow.

## RUST-BACKEND
Implement src-tauri services/commands per .agent/rules and skills. Write unit tests for the error translator, UTF-16 decode and path validation. Report cargo check/clippy results.

## FRONTEND-UI
Implement the UI exactly per docs/UI_SPEC.md using the obsidian-amber-ui skill. Mock data first via a feature flag, then wire to real commands. Verify at 1280x720 and 1920x1080.

## INTEGRATOR
Wire frontend to backend through src/lib/tauri.ts typed wrappers. Fix contract mismatches. Run end-to-end flows manually and list what is broken.

## QA-SECURITY
Review every command for injection, path traversal, secret leakage, over-broad capabilities. Try to break the cancel/concurrency logic. Output a findings list with severity and fixes, then apply the fixes.

## DOCS
Write README (install, WSL/USBIPD setup, Apple ID notes, 7-day limit), troubleshooting guide from translator rules, and a CHANGELOG.
