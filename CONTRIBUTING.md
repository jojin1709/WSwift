# Contributing to WSwift

Thanks for helping! WSwift is **open source (AGPL-3.0)** — see `LICENSE`.
By contributing, you keep your copyright on your contributions and license
them under **AGPL-3.0-only**, the same license as the project.

## Ground rules (from `.agent/rules/wswift.md`)

- **Never build commands by string interpolation.** Use `Command::new` +
  args arrays in Rust; the frontend sends structured run kinds only.
- Validate every path (canonicalize, inside a registered project root).
- Never store or log secrets (GitHub PAT lives in Windows Credential
  Manager; Apple ID credentials are never collected).
- Tauri capabilities: minimum permissions only. Strict CSP, no remote
  scripts.
- Small commits, one feature each; don't refactor unrelated files.
- TypeScript strict (no `any`); Rust clippy-clean and `cargo fmt`.

## Development setup

Prerequisites: Windows 10/11 (64-bit), Node.js, Rust
(`stable-x86_64-pc-windows-msvc`, pinned in `src-tauri/rust-toolchain.toml`),
and make sure Cargo is on `PATH` (e.g. `%USERPROFILE%\.cargo\bin`).

```powershell
npm ci
npm run tauri dev
```

## Run the checks (must all pass before sending a PR)

```powershell
cd src-tauri
cargo fmt --check
cargo check
cargo clippy -- -D warnings
cargo test
cargo audit   # if cargo-audit is installed: cargo install cargo-audit
cd ..
npm run build
npm test
npm audit
```

## Commit sign-off (Developer Certificate of Origin)

Every commit must carry a `Signed-off-by` line certifying the Developer
Certificate of Origin below. Add it with:

```powershell
git commit -s -m "your message"
```

This is the Developer Certificate of Origin (Version 1.1):

```
Developer Certificate of Origin
Version 1.1

Copyright (C) 2004, 2006 The Linux Kernel contributors (www.kernel.org)

Everyone is permitted to copy and distribute this document, but changing it is not allowed.

Developer Certification of Origin
Version 1.1

By making a contribution to this project, I certify that:

(a) The contribution was created in whole or in part by me and I
    have the right to submit it under the open source license
    indicated in the file; or

(b) The contribution is based upon previous work that, to the best
    of my knowledge, is covered under an appropriate open source
    license and I have the right under that license to submit that
    work with modifications, whether created in whole or in part
    by me, under the same open source license (unless I am
    permitted to submit under a different license), as indicated
    in the file; or

(c) The contribution was provided directly to me by some other
    person who certified (a), (b) or (c) and I have not modified
    it.

(d) I understand and agree that this project and the contribution
    are public and that a record of the contribution (including all
    personal information I submit with it, including my sign-off) is
    maintained indefinitely and may be redistributed consistent with
    this project or the open source license(s) involved.
```

Good practice: use your real name and an email you control in the
sign-off (GitHub's `noreply` address works too). One feature per commit,
tests for new logic, and keep the UI within the Obsidian Amber spec in
`docs/UI_SPEC.md`.
