## What does this PR do?

<!-- One or two sentences. Link the issue: Fixes #123 -->

## Checklist

- [ ] One feature per PR; unrelated files untouched
- [ ] `cargo fmt --check`, `cargo check`, `cargo clippy -- -D warnings`, `cargo test` pass (in `src-tauri`)
- [ ] `npm run build` and `npm test` pass
- [ ] New logic has tests
- [ ] No secrets in code, logs, or tests (GitHub token stays in Credential Manager)
- [ ] Frontend only calls typed wrappers in `src/lib/tauri.ts` (no raw invoke / arbitrary commands)
- [ ] Every commit is signed off (`git commit -s`, Developer Certificate of Origin) and contributions are licensed AGPL-3.0-only

## Screenshots / logs (if UI changed)

<!-- Before / after, or the relevant log excerpt -->
