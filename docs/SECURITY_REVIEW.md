# WSwift Security & QA Review (Phase 6c, step 1 — review only)

Date: 2026-12-22 · Scope: whole codebase at `main` after Phase 6b (`7fe21dc`) ·
Method: manual audit of every spawn site, file-I/O site, IPC surface, Tauri
config/capabilities, network path and frontend trust boundary, plus
`npm audit` (and an attempted `cargo audit`). **No code was changed for this
review** — every item below is a finding with a proposed fix, for a later step.

Severity key: **High** = fix before wider release · **Medium** = fix soon /
harden before 1.0 · **Low** = defense-in-depth / robustness polish.

Threat model assumed: a single-user Windows desktop app; the bundled webview
content is trusted, but a future XSS bug, a malicious project folder/repo, a
compromised download, or a second local user should not turn into token theft
or arbitrary code execution. Local same-user malware is mostly out of scope.

---

## Resolution status (updated in Phase 6c step 2)

| Finding | Status | Commit / notes |
| --- | --- | --- |
| H1 — free-form `start_run(program, args, cwd)` | **Fixed** | `49a91d6` — structured `RunKind` only; Rust builds argv; project kinds resolve cwd from the registry |
| H2 — opener `https://*` wildcard | **Fixed** | `10f7301` — exact-host allowlist (capability + frontend guard + tests both sides) |
| H3 — unpinned/unverified wizard downloads | **Fixed** | `8374e3e` — swiftly 1.2.0 + xtool 1.26.0 pinned in `services/pins.rs`, SHA-256 verified before install |
| M1 — askpass env exposure / temp script | **Fixed** | `45f7c86` — app-private dir, `create_new`, read-only, drop-guard delete, token env scoped to the one git process, `GIT_TERMINAL_PROMPT=0`, hooks disabled (`-c core.hooksPath=NUL`) on credentialed calls |
| M2 — artifact download URL/size/symlink | **Fixed** | `f503d5a` — api.github.com-only Bearer, token-free redirect, HTTPS-only, 200 MB / 1 GB / 5000-entry caps, fixed zip filename, symlink refusal, partial cleanup |
| M3 — Doctor timeout orphans | **Fixed** | `19ddb5a` — `kill_on_drop(true)` + explicit process-tree kill on timeout |
| M4 — passwordless sudo / `NOPASSWD:ALL` | **Accepted** | See “Accepted risks” below |
| M5 — unbounded log memory | **Fixed** | `19ddb5a` — 5000-line caps in Rust batcher and `useRun` (drop-oldest), 16K-char decoder line cap |
| M6 — Monaco → DOMPurify advisory | **Accepted** | See “Accepted risks” below |
| M7 — symlink-following file walk | **Fixed** | `19ddb5a` — `file_type()`-based walk, depth/entry caps |
| L1 — CSP hardening extras | Remaining (Low) | `object-src`/`base-uri`/`frame-ancestors` not yet added explicitly |
| L2 — `core:default` broader than documented | Remaining (Low) | Document or narrow when next touching capabilities |
| L3 — bare names via `PATH` | Remaining (Low) | Absolute resolution already used for vswhere/usbipd/winget; extend opportunistically |
| L4 — watcher ignores too little | Remaining (Low) | Add `.swiftpm`/`build`/`xtool` + burst coalescing when next touching watcher |
| L5 — double cloud-build start via palette | Remaining (Low) | Add in-flight guard in `handleStartCloudBuild` |
| L6 — HTTP client explicit redirect/timeout policy | **Partially fixed** | `f503d5a` (artifact path: no-redirect first hop, capped streaming); general client unchanged |
| L7 — editor TOCTOU symlink swap | Remaining (Low) | Precondition is local write access to the project tree |
| L8 — terminal escape injection | Remaining (Low) | Cosmetic spoofing only in current xterm config |
| L9 — startup `expect`s | Remaining (Low) | Fail-fast is defensible; a DB-recovery dialog is a nicety |
| L10 — watchpoints (labels/log_text/DB plaintext) | Standing guidance | No leak found; keep secrets out of argv/labels/history |
| L11 — dev-only code in release | **Fixed** | `49a91d6` — `DevPing` exists only under `cfg(debug_assertions)`; dev ping button stays `import.meta.env.DEV`-gated |
| §9 — `cargo audit` unavailable | Remaining (process) | Install `cargo-audit` + add audit steps to CI when CI exists |

### Accepted risks (with reasoning)

- **Passwordless WSL dev user (`NOPASSWD:ALL`, empty password) — M4.**
  Accepted for now: WSwift's whole local-build model needs scripted,
  non-interactive root inside a *throwaway dev distro* on a personal
  machine (the same reason the wizard creates a dedicated user instead of
  touching the host Windows account). The wizard UI explains the root user
  up front, and anything that can run as that Linux user already executes
  arbitrary code inside the distro — sudo mainly removes one more prompt.
  Residual risk (malicious build scripts get instant root in WSL) is real
  but bounded to the distro. Revisit if WSwift ever targets shared/
  multi-user machines: scope sudoers to specific commands then.
- **Monaco → DOMPurify advisory (GHSA-qm7q-q8h9-jg8q / GHSA-hrxw-jjj6-2g2g)
  — M6.** Accepted: the app renders no HTML anywhere (no
  `dangerouslySetInnerHTML`), so the sanitizer-bypass path has no entry
  point in WSwift today; Monaco's internal markdown rendering only ever
  sees WSwift's own editor models. The only published fix was a *breaking*
  Monaco downgrade — worse than the advisory. Revisit on the next Monaco
  bump that pulls a patched DOMPurify in-range; re-run `npm audit` then.

---

## Verified good (no action needed)

- **No shell-plugin / fs-plugin capabilities at all.** The frontend cannot
  touch the filesystem or a shell directly; every IPC call goes through the
  typed wrappers in `src/lib/tauri.ts` (grep confirms `invoke`/`listen`/
  `openUrl` appear nowhere else in `src/`). `src-tauri/capabilities/default.json:6-22`.
- **Rust spawns use `Command::new` + args arrays everywhere** — `git`
  (`github.rs:434`, incl. `git -C <path>`), `wsl` (`wsl.rs:371,447,489,552`),
  `swift` (`project.rs:303`), `code`/`explorer` (`project.rs:373,402`),
  `taskkill` (`runner.rs:425`). User values reaching WSL `bash -lc` scripts
  are passed as positional `"$1"`/`"$2"` argv, never interpolated into the
  script string: project creation (`project.rs:269`, name validated by
  `validate_project_name`), Doctor checks use constant scripts with
  distro/user as separate `-d`/`-u` argv (`doctor.rs:61-69`, call sites
  `doctor.rs:624,661,716,754`), wizard installs pass distro/user as argv
  (`SetupWizard.tsx` `runFromWizard`), Xcode.xip path is passed as `"$1"`
  (`App.tsx` `handleSelectXip`).
- **Validators are strict where it matters:** Linux username
  (`wsl.rs` `validate_linux_username`, `^[a-z_][a-z0-9_-]{0,30}$`), USBIPD
  busid (`validate_busid`), repo slug `owner/repo`
  (`github.rs` `validate_repo_slug`), project name (`project.rs`
  `validate_project_name`), settings keys/values
  (`commands/mod.rs` `validate_setting`: font-size range, boolean-only,
  allowlisted keys, verbatim-stripped parent dir).
- **Editor/file I/O is inside-project only:** `read_project_file` /
  `write_project_file` go through `validate_path_inside_project`
  (`project.rs:70-91`, canonicalize both sides then `starts_with`), so `../`,
  symlinks pointing outside, and absolute paths elsewhere are rejected.
- **Zip-Slip guard exists and is tested:** `safe_zip_entry_path`
  (`github.rs:108-117`) rejects any non-`Normal` component (`..`, `/`, drive
  prefixes) — see Medium #5 for its remaining gaps (sizes, symlinks).
- **GitHub token hygiene is largely right:** stored only in Windows
  Credential Manager via `keyring` (`github.rs` `read_token_from_keyring` /
  `save_github_token`), never returned to the frontend (`GitHubAuthStatus`
  has no token field), never in argv (askpass env indirection,
  `github.rs:461-463`), redacted from git stdout/stderr before errors are
  built (`redact_secrets`, `github.rs:263-279`, applied at `:298-313,503`),
  askpass file deleted after use on success, failure, and spawn-error paths
  (`github.rs:470-471,485-486`). No token material in SQLite (schema in
  `services/db.rs` has no secret columns), toasts/history log text for cloud
  runs stores the *redacted* backend error text.
- **CSP is strict where it counts:** `script-src 'self'` — no remote
  scripts, no `unsafe-inline` scripts, no `eval`
  (`src-tauri/tauri.conf.json:28`). Monaco is bundled locally
  (`QuickEditor.tsx` `loader.config({ monaco })`), satisfying the
  no-remote-scripts rule.
- **TLS:** reqwest built with `rustls-tls`, `default-features = false`
  (`src-tauri/Cargo.toml:27`); no `danger_accept_invalid_certs` anywhere;
  API base is a constant `https://api.github.com`.
- **Frontend XSS surface is minimal:** no `dangerouslySetInnerHTML`,
  `innerHTML`, `eval`, `new Function`, `localStorage`/`sessionStorage`, or
  `window.open` anywhere in `src/` (grep-verified). Raw log/error text is
  rendered as React text / `<pre>` / xterm text, all escaped by construction.
- **Production panics are rare:** the only non-test `expect`s are the two
  startup fail-fasts in `lib.rs:28,105` (see Low #14). DB locking handles
  poisoning with `AppError` instead of unwrapping (`services/db.rs`).

---

## High

### H1. `start_run` accepts arbitrary arguments for allowlisted programs — effectively arbitrary code execution if the webview is ever compromised
- **Where:** `src-tauri/src/services/runner.rs:251-256`
  (`cmd.args(&request.args)` with no per-program argument validation),
  `validate_program` at `runner.rs:197-232` checks only the executable name.
- **What's wrong:** Any caller of the `start_run` IPC command can run e.g.
  `wsl -u root -e bash -lc <anything>`, `winget install <anything>`,
  `swift build` in an arbitrary `cwd` (the `cwd` check at
  `runner.rs:258-269` only verifies the folder *exists* — it is not required
  to be inside a registered project), or `git -C <any path> <anything>`.
  Today only first-party wizard/dashboard code calls this, so this is
  defense-in-depth rather than a live hole — but it converts any future XSS
  or confused-deputy bug in the webview into full user (and WSL-root) code
  execution, and it bypasses the “frontend never calls shell directly”
  architecture rule in spirit.
- **Fix:** Replace free-form `program + args` with structured run kinds
  (e.g. `RunKind::WslSwiftVersion`, `WizardStep(n)`, `Ping`) resolved to
  fixed argv in Rust; or at minimum per-program argv validators that reject
  `-u root`, `bash -lc`/`sh -c` from the frontend, and require `cwd` inside
  the active registered project. Keep the allowlist test as a floor, not the
  ceiling.

### H2. Opener capability allows *any* `https://*` URL
- **Where:** `src-tauri/capabilities/default.json:16-21`
  (`{ "url": "https://*" }`), wrapper `openExternalUrl`
  (`src/lib/tauri.ts:460-462`).
- **What's wrong:** Any URL string that reaches the opener — Doctor fix
  actions (backend constants today), `cloudRun.htmlUrl` from the GitHub API
  (`CloudPage.tsx:328`), history `entry.url` from SQLite
  (`BuildPage.tsx:249`), hardcoded Settings links — opens in the user's
  browser with no host restriction. A compromised API response or a future
  “click this link” feature becomes a phishing-grade redirector, and it
  contradicts the project rule of minimum permissions
  (`.agent/rules/wswift.md` security section).
- **Fix:** Replace with an explicit allowlist, e.g.
  `https://github.com/*`, `https://api.github.com/*`,
  `https://developer.apple.com/*`, `https://xcodereleases.com/*`,
  `https://www.swift.org/*`, `https://download.swift.org/*`,
  `https://visualstudio.microsoft.com/*`, `https://www.linkedin.com/*`
  (only the hosts actually linked today). Consider validating the URL in
  `openExternalUrl` itself as a second layer.

### H3. Wizard installs download and execute unpinned, unverified binaries (one as root)
- **Where:** `src/features/doctor/SetupWizard.tsx:65` (swiftly tarball:
  `curl -fL https://download.swift.org/swiftly/linux/swiftly-$(uname -m).tar.gz`,
  then `./swiftly init` + `swiftly install --use 6.4`),
  `:83` (xtool AppImage from `releases/latest/download`, stored at
  `~/.local/bin/xtool.AppImage`, executed on *every* xtool invocation via the
  wrapper at `:82`), plus root `apt-get` installs at `:58` and `:642`.
- **What's wrong:** “Latest” moving targets, no version pin, no SHA-256 (or
  signature) verification before execution. `curl -fL` follows redirects;
  a compromised CDN/GitHub release (or a future “latest” regression) is
  executed with user (swiftly/xtool) or root (apt steps run as WSL root)
  privileges inside the user's distro, and the xtool AppImage persists as a
  permanent execution path. apt itself is signed by the distro repos, so
  that part is comparatively sound.
- **Fix:** Pin exact versions (swiftly + xtool), download with `curl --proto
  '=https'`, verify a pinned SHA-256 before install (publish the expected
  hashes in the repo/README alongside the script), fail closed on mismatch,
  and re-verify the AppImage hash when the wrapper first runs. Document the
  residual trust in the README's Setup Wizard section.

---

## Medium

### M1. GitHub token is exposed to git child processes (hooks/helpers) via environment, and the askpass script is a replaceable temp file
- **Where:** `src-tauri/src/commands/github.rs:448-464` (temp `.cmd` in
  `%TEMP%` with a UUID name, token in `WSWIFT_GIT_TOKEN` env var at `:463`).
- **What's wrong:** (a) The env var is inherited by everything git spawns —
  including repository `pre-push` hooks and credential helpers in an
  *existing* user repo — so a malicious hook in a cloned/opened project can
  read the token during `push`/`ls-remote`. (b) The `.cmd` file is written
  with default inherited ACLs in the shared temp directory and only deleted
  after git exits; predictability is mitigated by the UUID name, but a
  same-user attacker/process could still win a replace race on a multi-user
  machine. The script *contents* are safe (only `echo %WSWIFT_GIT_TOKEN%`,
  the token itself is never written to disk), and deletion on all normal
  paths is correct — a hard kill mid-push can orphan the (token-free) file.
- **Fix:** Prefer feeding credentials without a world-visible env var, e.g.
  a one-shot credential-helper command (`git -c credential.helper=…`) whose
  stdin/protocol is static, or pass the token via a pipe/`GIT_ASKPASS`
  *program in the app directory* that reads a per-invocation secret from an
  inherited-only handle. At minimum: create the script inside an
  app-private temp subdirectory, restrict its ACL to the current user,
  register deletion via a drop guard, and unset `WSWIFT_GIT_TOKEN` for
  non-credential git calls (already the case — keep it that way).

### M2. Cloud artifact download: URL not origin-checked, no size limits (zip bomb / memory), filename traversal via server-supplied artifact name
- **Where:** `src-tauri/src/commands/github.rs:1053-1072` (download URL taken
  from API JSON and fetched with the `Authorization` header attached, body
  read fully into memory), `:1080` (`out_dir.join(format!("{artifact_name}.zip"))`),
  `:1106-1114` (`entry.read_to_end` + `fs::write` per entry, unbounded).
- **What's wrong:** `archive_download_url` is trusted blindly — if a
  (compromised/MITM-proof-but-buggy) API response pointed it at another host,
  the `Bearer` header would be sent there on the first request (reqwest only
  strips sensitive headers on *redirects*, not on the initial URL). No
  `Content-Length`/streaming cap on the zip or on any decompressed entry, so
  a hostile artifact is a memory/disk exhaustion (zip bomb) vector. The
  artifact *name* comes from the server and is used unsanitized in a path
  join. Extraction itself correctly rejects `..`/absolute entries
  (`safe_zip_entry_path`, `github.rs:108-117`), but writes follow
  pre-existing symlinks inside `build/` (a planted symlink in the project
  could redirect a write outside it), and the zip response status is never
  checked before treating the body as a zip.
- **Fix:** Validate `download_url` parses as `https` with host
  `api.github.com` before attaching credentials; check response status;
  stream with a hard byte cap (e.g. 512 MB zip / 2 GB extracted, per-entry
  cap) using `entry.size()` pre-checks; sanitize the artifact name to a
  plain file name (`Path::file_name` equivalent + allowlist charset);
  refuse to write through symlinked parents (canonicalize `out_dir` and
  verify each target's parent stays inside it before writing).

### M3. Doctor timeouts can orphan processes
- **Where:** `src-tauri/src/commands/doctor.rs:39-58`
  (`timeout(CHECK_TIMEOUT, cmd.output())`, no `kill_on_drop`).
- **What's wrong:** When the 8s timeout fires, the `output()` future is
  dropped but the child (`wsl.exe`, `swift.exe`, …) is not killed — tokio
  only kills on drop if `kill_on_drop(true)` was set, which it isn't here
  (the runner correctly sets it at `runner.rs:256`). Hung WSL probes can
  accumulate orphans across re-checks.
- **Fix:** `.kill_on_drop(true)` on the Doctor's `Command`, and ideally
  kill the process tree like the runner (`taskkill /T /F`) since `wsl.exe`
  children outlive their parent.

### M4. Passwordless WSL user + blanket `NOPASSWD:ALL` sudoers (intentional, but wider than needed)
- **Where:** `src-tauri/src/commands/wsl.rs:523`
  (`passwd -d` — empty password) and `:525`
  (`{user} ALL=(ALL) NOPASSWD:ALL` written to `/etc/sudoers.d/…`).
- **What's wrong:** By design for a local dev environment, and the wizard UI
  does explain the root user creation — but *any* process running as that
  Linux user is instantly root with no prompt, forever, including anything
  a malicious SwiftPM `Package.swift` build script executes during a local
  build. The sudoers entry is also dropped in with `python3 -c`
  (`wsl.rs:530-534`, argv-safe) without `visudo -c` validation, and the
  companion script at `wsl.rs:545` rewrites `/etc/wsl.conf` through
  `configparser`, silently discarding comments/formatting (robustness, not
  security).
- **Fix:** Scope the sudoers entry to the exact commands WSwift needs
  (`apt-get`, `useradd`, the usbmuxd install) with absolute paths, keep the
  upfront UI warning, validate with `visudo -cf` before installing, and
  document the tradeoff prominently in the README. Consider a per-invocation
  `sudo -n` check that fails closed to a clear error instead of silently
  assuming passwordlessness.

### M5. Unbounded log accumulation (frontend state + a single endless line)
- **Where:** `src/hooks/useRun.ts:157` (`chunks: [...run.chunks, chunk]`
  grows forever for the life of the session; runs are only freed when the
  user closes a tab), `src-tauri/src/services/runner.rs:52-60,128-152`
  (`StreamLineDecoder.pending_text` has no cap — one never-ending line with
  no `\n` allocates without bound).
- **What's wrong:** A verbose or hostile-output command (huge `apt` run,
  binary spew, a build loop) can grow webview memory by gigabytes in a long
  session; xterm's own 10k-line scrollback (`LogDrawer`) caps rendering but
  not the React state feeding it. The backend channel is correctly bounded
  (256, `runner.rs:290`) — the unbounded part is downstream.
- **Fix:** Cap retained chunks per run (e.g. last ~2,000 lines / ~2 MB,
  drop-oldest in `useRun`), cap a single decoded line in
  `StreamLineDecoder` (flush at e.g. 64 KiB), and cap `appendLogRun` text
  similarly. Persisted history intentionally does not store streamed logs,
  so this is purely in-session memory.

### M6. npm audit: high-severity DOMPurify advisory arriving transitively via Monaco (not currently exploitable here)
- **Where:** dependency tree — `monaco-editor@0.58.0` → `dompurify` (see
  §9). No first-party DOMPurify use; the app renders no HTML
  (`dangerouslySetInnerHTML` absent).
- **What's wrong:** `GHSA-qm7q-q8h9-jg8q` / `GHSA-hrxw-jjj6-2g2g`
  (“SAFE_FOR_TEMPLATES bypass”) — severity *high* on paper. Monaco uses
  DOMPurify internally when rendering markdown hover content; WSwift's
  hovers come from its own editor models, not attacker HTML, so practical
  risk today is low — but shipping a known-high transitive is a bad look
  and the fix path (`npm audit fix --force`) wants a *breaking* Monaco
  downgrade to 0.53.0, which must be a deliberate, tested change.
- **Fix:** Track upstream Monaco's DOMPurify bump; consider an npm
  `overrides` entry forcing a patched DOMPurify within Monaco's range if
  compatible, with a Monaco smoke test (open editor, hover, save) after the
  bump. Re-audit on a schedule (CI `npm audit --audit-level=high`).

### M7. File-tree walk follows symlinks with no depth/cycle bound
- **Where:** `src-tauri/src/commands/project.rs:102-139`
  (`collect_files`: `path.is_dir()` follows symlinks and recurses;
  `should_ignore_path` only skips named dirs).
- **What's wrong:** A project containing a symlinked directory pointing
  outside the project gets walked and its editable-extension files listed
  (reads are still blocked later by `validate_path_inside_project`, so this
  is a listing/metadata leak, not a read bypass); a symlink cycle recurses
  until stack exhaustion. The watcher has the same blind spot for events
  (though it only emits paths).
- **Fix:** In `collect_files`, use `symlink_metadata`/`file_type()` and
  refuse to recurse into symlinked dirs (or canonicalize and require the
  target to stay under the project root); add a max depth (e.g. 32) and a
  max entry count.

---

## Low

### L1. CSP hardening gaps (minor)
- **Where:** `src-tauri/tauri.conf.json:28`.
- `style-src 'self' 'unsafe-inline'` is needed by xterm/Monaco but should be
  revisited if a future Monaco version allows a nonce/hash. Missing
  explicit `object-src 'none'`, `base-uri 'self'`, `frame-ancestors 'none'`
  — with `default-src 'self'` the practical exposure is small, but explicit
  hardening is free. `connect-src … http://ipc.localhost` is Tauri's IPC
  transport, expected.

### L2. `core:default` is broader than the documented minimum
- **Where:** `src-tauri/capabilities/default.json:7`
  (next to the explicitly-listed window permissions at `:8-14`).
- `core:default` pulls in the default ACL sets for core plugins (event,
  path, window defaults, …). The manual window list that follows is the
  *documented* minimum in `docs/ARCHITECTURE.md`, but the effective grant is
  wider. Needs audit: either drop `core:default` and enumerate exactly what
  the titlebar/palette/log listeners use, or document why each default is
  required. `dialog:allow-open` (`:15`) is correctly scoped to the picker
  only (no fs read grant — returned paths are re-validated in Rust).

### L3. Bare executable names resolved through `PATH`
- **Where:** `runner.rs:251` (`resolve_executable_path`), `github.rs:434`
  (`git`), `project.rs:271,303,373` (`wsl`/`swift`/`code`), `wsl.rs`
  (`wsl`, usbipd). Windows `CreateProcess` searches app dir → system dirs →
  `PATH` (not the cwd), which limits hijack risk, but a user-writable
  directory early in `PATH` still wins. `vswhere`/`usbipd`/`winget` already
  resolve to absolute known paths (`doctor.rs:72-83`, `wsl.rs`
  `resolve_usbipd_path`, `runner.rs` `resolve_executable_path`) — extend
  that treatment to `git`/`code`/`swift` where a canonical install location
  exists, and document the residual PATH trust.

### L4. Watcher ignores too little — event floods during builds
- **Where:** `src-tauri/src/services/watcher.rs:17`
  (`IGNORED_DIRS = [".build", ".git", "node_modules"]`; misses `.swiftpm/`,
  `build/`, `xtool/` — the very outputs WSwift itself creates).
  Debounce is per-path 300ms (`watcher.rs:16`) with an unbounded pending
  map and one event per path.
- **Fix:** Add `.swiftpm`, `build`, `xtool` to the ignore list; cap pending
  entries and/or coalesce bursts into a single “changed” event.

### L5. Cloud build can be started twice concurrently (palette bypasses the disabled button)
- **Where:** `src/app/App.tsx:651` (`handleStartCloudBuild` has no
  in-flight guard) invoked from the palette at `App.tsx:992` while the
  Cloud page button is disabled during a build. Two concurrent builds race
  on git push, the shared cancel ref (`cloudCancelRequestedRef`), and
  history rows.
- **Fix:** Early-return in `handleStartCloudBuild` when a build is already
  running (ref guard), and disable the palette command while building.

### L6. HTTP client: single 30s timeout, default redirect policy, no rate-limit backoff
- **Where:** `src-tauri/src/commands/github.rs:39-41`.
- One total timeout for every call (artifact download included) and
  reqwest's default of up to 10 redirects. Redirects are *needed* for
  artifact downloads (GitHub → signed storage URL) and reqwest strips the
  `Authorization` header on cross-host redirects, but the policy should be
  explicit: cap redirects (e.g. 5), keep the 30s timeout per-request phase,
  and honor `Retry-After`/secondary-rate-limit 403s with a short backoff in
  the poll loop instead of failing straight to the panel.

### L7. TOCTOU on editor read/write (symlink swap between check and use)
- **Where:** `src-tauri/src/commands/project.rs:70-91` (validate) →
  `:439` read / `:453` write.
- Canonicalize-then-open is check-then-use; a local attacker who can swap a
  path inside the project between the two syscalls could redirect a write
  outside it. Requires write access to the project tree already — hence
  Low. Fix if ever hardened: open with `O_NOFOLLOW`-equivalent semantics
  (`OpenOptions` + handle-based relative opens are awkward on Windows;
  re-canonicalize the opened file and compare).

### L8. Terminal escape injection from command output (cosmetic)
- **Where:** `src/app/LogDrawer.tsx` `formatChunkForTerminal`
  (stderr lines are ANSI-wrapped; line *content* is passed through raw).
- Output from git/winget/apt/build scripts can contain OSC sequences
  (title changes, hyperlinks). xterm.js here has no link handler or
  clipboard integration enabled, limiting impact to display spoofing.
  Fix optionally: strip C1/OSC sequences from lines in `pump_stream`
  before emitting, keeping SGR colors.

### L9. Startup `expect`s crash with no UI instead of an error state
- **Where:** `src-tauri/src/lib.rs:28` (DB open) and `:105` (Tauri run loop).
- A corrupted/locked `wswift.db` at launch is an unrecoverable panic with a
  console message rather than the Error Translator treatment every other
  failure gets. Low (fail-fast is defensible) — but a “database is locked /
  corrupted” dialog with a “rename & recreate” recovery path would be
  kinder. Related: SQLite is opened with defaults (no WAL/`busy_timeout`);
  the single `Mutex<Connection>` (`services/db.rs`) makes locking errors
  unlikely, and mutex poisoning is correctly mapped to `DB_LOCK` errors
  rather than panics.

### L10. Residual watchpoints (no current leak found)
- **Run history `label`** is built from `program + args.join(" ")`
  (`runner.rs:242-248`) and persisted; today no caller puts secrets in
  args/labels (wizard labels are fixed strings), but keep it that way —
  anything passed to `start_run` args must be treated as publishable to
  the history table, toasts, and “Copy for AI help”.
- **Cloud `log_text`** stores the redacted backend error text (good), but
  also raw GitHub API error bodies via `map_github_status_error`; those
  bodies echo GitHub's message only, never the token — verified by reading
  every `with_raw` site in `github.rs`. Keep new error paths away from
  interpolating `Authorization` headers or request URLs with credentials.
- **Askpass orphan file:** if the app is killed mid-push the `.cmd` remains
  in `%TEMP%` — it contains no secret (only `echo %WSWIFT_GIT_TOKEN%`), so
  impact is nil, but a startup sweep of `wswift_askpass_*.cmd` is cheap.
- **DB file itself** (`wswift.db` in app-data) holds settings/projects/
  history in plaintext — by design there are no secrets in it; its ACLs are
  the profile defaults. Keep it that way; never add token columns.

### L11. Dev-only affordances in release builds (verified inert, keep it that way)
- The “Dev: Test run” ping button is gated on `import.meta.env.DEV`
  (`DoctorDashboard.tsx`), which Vite folds away in production builds.
  `tauri.conf.json` `devUrl` is dev-only by construction. No remote
  content, no eval, no debug backdoors found. `ping` in the runner
  allowlist exists solely for that dev button + tests; consider dropping
  `ping` from `ALLOWED_EXECUTABLES` in release builds.

---

## 8. Concurrency & robustness notes (beyond findings above)

- **Runner cancel race (minor):** `cancel_run` (`runner.rs:336-346`)
  removes the map entry *before* `taskkill` runs; the waiter task also
  removes + emits `run:exit`. A cancel racing natural exit is benign (kill
  targets a dead/recycled PID — `taskkill /T /F` on a stale PID is the
  classic small race; PID reuse within the same tick is improbable).
  The PID is recorded only *after* spawn (`runner.rs:284-285`), so a cancel
  arriving in the spawn window is a no-op — acceptable.
- **Zombie processes:** the waiter always `child.wait()`s (normal path);
  `kill_on_drop(true)` covers task abandonment. Doctor timeouts are the
  exception (M3).
- **Cloud polling:** the frontend loop polls up to 120 times with 5–15s
  backoff and then stops silently (status text remains at the last poll —
  acceptable, but a “still running on GitHub, check the link” terminal
  message would be clearer).
- **Watcher thread:** single debounce thread, `recv_timeout` loop; a dead
  watcher channel ends the thread cleanly. No panics found on its paths.

## 9. Dependency audit results

- **`cargo audit`: NOT AVAILABLE** — `cargo-audit` is not installed in this
  environment (`error: no such command: 'audit'`). No Rust advisories were
  therefore checked this run. Recommendation: `cargo install cargo-audit`
  locally and add `cargo audit` (+ `cargo deny` for licenses/duplicates) to
  CI; the direct tree is small (`src-tauri/Cargo.toml:16-28`: tauri 2,
  tokio, rusqlite/bundled SQLite, reqwest/rustls, zip/deflate, keyring,
  notify, dunce).
- **`npm audit`: 2 vulnerabilities** — 1 high, 1 moderate, 0 critical:
  `dompurify <=3.4.18` (GHSA-qm7q-q8h9-jg8q, GHSA-hrxw-jjj6-2g2g), pulled in
  by `monaco-editor@0.58.0` (see M6; auto-fix requires a breaking Monaco
  downgrade and was *not* applied — this step changes no code). Direct
  deps (versions at review time): react 19.3, monaco-editor 0.58,
  @tauri-apps/api 2.13, xterm 6.0, lucide-react 0.469, Vite 6.4.6,
  TypeScript 5.9.3 — all current majors.

---

## Top 10 fixes, in priority order

1. **Lock down `start_run`** — structured run kinds or per-program argv
   validation; reject frontend `bash -lc`/`-u root`; require `cwd` inside
   the active project. (`runner.rs:251-269`) — H1
2. **Narrow the opener allowlist** to the hosts actually linked (github.com,
   api.github.com, developer.apple.com, xcodereleases.com, swift.org,
   download.swift.org, visualstudio.microsoft.com, linkedin.com).
   (`capabilities/default.json:19`) — H2
3. **Pin + checksum wizard downloads** (swiftly tarball, xtool AppImage):
   exact versions, SHA-256 verification before execution, documented in
   the README. (`SetupWizard.tsx:65,83`) — H3
4. **Validate the artifact download URL origin** before sending the Bearer
   header; add status check + size caps (downloaded and per-entry). 
   (`github.rs:1053-1114`) — M2
5. **Move git credentials off the inherited environment** (credential
   helper / app-private askpass with a drop-guard delete and tight ACLs).
   (`github.rs:448-464`) — M1
6. **Scope the WSL sudoers entry** to the commands WSwift needs, validate
   with `visudo -c`, warn explicitly about the empty password.
   (`wsl.rs:523-537`) — M4
7. **Kill Doctor-check processes on timeout** (`kill_on_drop(true)` +
   process-tree kill), mirroring the runner. (`doctor.rs:39-49`) — M3
8. **Bound log memory**: cap retained chunks per run in `useRun` and cap
   single-line length in `StreamLineDecoder`. (`useRun.ts:157`,
   `runner.rs:52-60`) — M5
9. **Stop following symlinks in `collect_files`** (skip symlinked dirs,
   depth/entry caps). (`project.rs:111-112`) — M7
10. **Add dependency auditing to CI** (`cargo audit`, `cargo deny`,
    `npm audit --audit-level=high`) and resolve the Monaco/DOMPurify
    advisory on the next Monaco bump. (§9, M6)

*End of review. No code was modified in this step; fixes above are proposed
for a follow-up step, one commit per fix where practical.*
