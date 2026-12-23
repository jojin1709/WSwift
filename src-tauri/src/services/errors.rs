// SPDX-License-Identifier: AGPL-3.0-only
//! Error Translator: turns a raw [`AppError`] (Rust message + stderr) into
//! a plain-English title, cause, and numbered fix steps for the UI's
//! "Fix it" panel. Rules match first on the stable error `code`, then on
//! patterns in the raw output (which is how streamed-run failures, where
//! only exit code + log text exist, get translated too).
//!
//! The original `raw` output is always carried through unchanged so the
//! panel's "Show raw" toggle and "Copy for AI help" button lose nothing.

use crate::models::{AppError, TranslatedError};

fn contains(haystack: &str, needle: &str) -> bool {
    haystack
        .to_ascii_lowercase()
        .contains(&needle.to_ascii_lowercase())
}

/// First Swift compiler diagnostic line (`file.swift:line:col: error: ...`).
fn first_swift_diagnostic(text: &str) -> Option<&str> {
    text.lines()
        .map(str::trim)
        .find(|line| line.contains(".swift:") && line.to_ascii_lowercase().contains("error:"))
}

/// Translates any error into plain English. Existing `steps` on the error
/// are preserved (appended after rule steps, de-duplicated).
pub fn translate_error(err: &AppError) -> TranslatedError {
    let raw_text = err.raw.clone().unwrap_or_default();
    let haystack = format!("{}\n{}\n{}", err.code, err.message, raw_text);

    let (title, cause, steps): (&str, String, Vec<&str>) = match err.code.as_str() {
        "GIT_REMOTE_NOT_EMPTY" => (
            "That GitHub repo already has commits",
            err.message.clone(),
            vec![
                "Use a brand-new, completely empty GitHub repo for this project (no README or template).",
                "Or delete the existing commits on the remote 'main' branch.",
                "Then click Build on Cloud Mac again. WSwift will never force-push over someone else's commits.",
            ],
        ),
        "GITHUB_401" | "GITHUB_AUTH_MISSING" | "EMPTY_TOKEN" => (
            "GitHub rejected your sign-in",
            "Your saved GitHub token is missing, expired, or revoked, so GitHub refused the request.".into(),
            vec![
                "On the Cloud page, paste a fresh Personal Access Token and click Validate & save.",
                "Make sure the token has not expired (GitHub tokens can be set to expire after 7-90 days).",
            ],
        ),
        "GITHUB_403" => (
            "GitHub said no (403)",
            "GitHub denied access. Usually the token is missing the 'repo' or 'workflow' scope, or the API rate limit was hit.".into(),
            vec![
                "Re-create the token with the 'repo' and 'workflow' scopes enabled.",
                "Wait a few minutes if you may have hit the API rate limit, then try again.",
            ],
        ),
        "GITHUB_404" => (
            "GitHub repo or workflow not found",
            "GitHub could not find the repository, or the wswift-ios.yml workflow is not on the default branch yet.".into(),
            vec![
                "Check the repo slug on the Cloud page is exactly 'owner/repo'.",
                "Make sure the workflow file was pushed to the 'main' branch of that repo.",
            ],
        ),
        "NO_REPO_LINKED" => (
            "No GitHub repo linked yet",
            "WSwift does not know which GitHub repository this project should build from.".into(),
            vec![
                "On the Cloud page, type an existing 'owner/repo' and click Use existing, or create a new private repo.",
            ],
        ),
        "NO_ARTIFACTS" => (
            "No IPA artifact was uploaded",
            "The Cloud Mac run finished without uploading the unsigned-ios-ipa artifact.".into(),
            vec![
                "Open the run on GitHub (View on GitHub) and check which step failed.",
                "If the build step failed, fix the Swift errors shown there, then build again.",
            ],
        ),
        "DISALLOWED_PROGRAM" | "EMPTY_PROGRAM" => (
            "That command is not allowed",
            "WSwift only runs an allowlisted set of tools (swift, wsl, xtool, git, code, winget, usbipd).".into(),
            vec!["Use one of the built-in actions instead of typing a custom command."],
        ),
        "INVALID_CWD" | "INVALID_PATH" | "INVALID_PROJECT_ROOT" | "FILE_NOT_FOUND"
        | "PROJECT_NOT_FOUND" => (
            "That folder could not be found",
            "The project folder may have been moved, deleted, or renamed since it was added to WSwift.".into(),
            vec![
                "Remove the project on the Projects page and add it again from its current location.",
                "If the folder is inside OneDrive, moving it to C:\\wswift-projects avoids sync/locking problems.",
            ],
        ),
        "PATH_OUTSIDE_PROJECT" => (
            "That file is outside the project",
            "WSwift only opens files that live inside a registered project folder.".into(),
            vec!["Open the file from inside the project folder, or add that folder as its own project."],
        ),
        "SPAWN_FAILED" => (
            "A tool could not be started",
            format!("{} Make sure it is installed and on PATH.", err.message),
            vec![
                "Run the Environment Doctor on the Dashboard to see which tool is missing.",
                "Use the Setup Wizard (Dashboard) to install missing pieces.",
            ],
        ),
        "USBIPD_MISSING" | "USBIPD_LIST_FAILED" | "USBIPD_ATTACH_FAILED" | "WSL_USER_FAILED"
            if contains(&haystack, "usbipd") =>
        {
            (
                "Your iPhone isn't visible to WSL yet",
                "USB/IP passthrough is not sharing the iPhone with Linux, so tools inside WSL cannot see it.".into(),
                vec![
                    "In the right sidebar (or Setup Wizard step 3), click Refresh devices.",
                    "If your iPhone is 'Not shared', click Bind (Windows will ask for administrator permission).",
                    "Then click Attach to WSL and unlock the iPhone, tapping Trust if prompted.",
                ],
            )
        }
        "NETWORK_ERROR" | "HTTP_CLIENT" | "DOWNLOAD_FAILED" => (
            "Network problem",
            "WSwift could not reach GitHub. Your connection may be down, or a firewall/VPN is blocking it.".into(),
            vec![
                "Check your internet connection and try again in a moment.",
                "If you use a VPN or firewall, allow api.github.com and github.com.",
            ],
        ),
        "UNZIP_FAILED" => (
            "The downloaded artifact was damaged",
            "The IPA zip downloaded from GitHub could not be extracted.".into(),
            vec!["Click Download again on the Cloud page to fetch a fresh copy."],
        ),
        "CLOUD_BUILD_FAILED" => (
            "The Cloud Mac build failed",
            err.message.clone(),
            vec![
                "Open the run on GitHub (View on GitHub) and look at the failed step's log.",
                "Fix the Swift/build errors shown there, then build again.",
            ],
        ),
        _ if contains(&haystack, "WSWIFT_CHECKSUM_MISMATCH") => (
            "Download didn't match the expected checksum",
            "The file downloaded during setup failed its SHA-256 check against the version pinned in WSwift, so nothing from it was installed or executed.".into(),
            vec![
                "Run the step again — a truncated or corrupted download is the most likely cause.",
                "If it keeps failing, the pinned version in WSwift may be outdated; tell the developer (see services/pins.rs).",
            ],
        ),
        // --- local iOS build failures (Phase 4a) ---
        _ if first_swift_diagnostic(&haystack).is_some() => (
            "Swift compile error",
            format!(
                "The Swift compiler rejected your code: {}",
                first_swift_diagnostic(&haystack).unwrap_or_default()
            ),
            vec![
                "Open the file at the reported line in the Quick editor and fix the error.",
                "Then run Build iOS app locally again.",
            ],
        ),
        _ if contains(&haystack, "xcode.xip")
            || (contains(&haystack, "sdk")
                && (contains(&haystack, "unable to find")
                    || contains(&haystack, "not installed")
                    || contains(&haystack, "could not find")
                    || contains(&haystack, "missing"))
                && !contains(&haystack, "android")) =>
        {
            (
                "The iOS SDK isn't installed for xtool",
                "The Darwin/iOS SDK that xtool needs was not found, so the build cannot start.".into(),
                vec![
                    "Open the Setup Wizard (Dashboard) step 4 and install the iOS SDK from your Xcode.xip.",
                    "Then re-check the Doctor until the iOS SDK card is green, and build again.",
                ],
            )
        }
        _ if contains(&haystack, "package.swift")
            && (contains(&haystack, "could not find")
                || contains(&haystack, "not found")
                || contains(&haystack, "no such file")) =>
        {
            (
                "No Package.swift in this project",
                "xtool builds SwiftPM projects only (no .xcodeproj), and this folder has no Package.swift.".into(),
                vec![
                    "Add or restore Package.swift in the project root (the Projects page can create a new SwiftPM project).",
                    "SwiftUI apps on iOS need an xtool-style package (see the Projects page templates).",
                ],
            )
        }
        _ if ((contains(&haystack, "apple id")
            || contains(&haystack, "apple developer"))
            && (contains(&haystack, "login")
                || contains(&haystack, "log in")
                || contains(&haystack, "sign in")
                || contains(&haystack, "auth")
                || contains(&haystack, "required")))
            || contains(&haystack, "not logged in") =>
        {
            (
                "Apple ID sign-in is required",
                "This step needs an Apple Developer Services login (for signing/installing). An unsigned build does not."
                    .into(),
                vec![
                    "Run `xtool auth login` in a terminal inside WSL and sign in with your (secondary) Apple ID.",
                    "Free Apple ID builds expire after 7 days.",
                    "WSwift never asks for or stores your Apple ID password or 2FA code.",
                ],
            )
        }
        // --- Cloud Preview failures (Phase 7a) ---
        _ if err.code == "PREVIEW_WORKFLOW_MISSING"
            || (contains(&haystack, "workflow")
                && contains(&haystack, "not found")
                && contains(&haystack, "preview")) =>
        {
            (
                "The preview workflow isn't on GitHub yet",
                "GitHub could not find wswift-preview.yml on the repo's main branch, so the preview could not start.".into(),
                vec![
                    "Click Preview in cloud again in a few seconds (WSwift pushes the workflow first).",
                    "If it keeps failing, check that Actions is enabled for the repository on GitHub.",
                ],
            )
        }
        _ if err.code == "NO_PREVIEW_ARTIFACT" => (
            "No preview screenshots were produced",
            "The Cloud Preview run finished without uploading the 'simulator-preview' artifact (the simulator may have failed to boot or the app did not launch).".into(),
            vec![
                "Open the run on GitHub and check the 'Boot simulator' and 'Install and launch' steps.",
                "Make sure the app has a valid bundle id, then try again.",
            ],
        ),
        _ if contains(&haystack, "unable to boot")
            || contains(&haystack, "coresimulator")
            || contains(&haystack, "simctl") =>
        {
            (
                "The iOS Simulator couldn't start",
                "The macOS runner failed to boot the iPhone Simulator, so no screenshot could be taken.".into(),
                vec![
                    "Try again - simulator boot failures on runners are often transient.",
                    "If it persists, open the run on GitHub and check the 'Boot simulator' step output.",
                ],
            )
        }
        _ if contains(&haystack, "authentication failed") => (
            "GitHub rejected your sign-in",
            "Git refused the push because the token was rejected. It may have expired or lacks the 'repo'/'workflow' scopes.".into(),
            vec![
                "On the Cloud page, save a fresh token with 'repo' and 'workflow' scopes.",
                "Then click Build on Cloud Mac again.",
            ],
        ),
        _ if contains(&haystack, "non-fast-forward") || contains(&haystack, "rejected") && contains(&haystack, "main") => (
            "GitHub repo has newer commits",
            "The remote 'main' has commits that are not in this project, so git refused the push.".into(),
            vec![
                "Use a brand-new empty GitHub repo for this project (WSwift will not force-push).",
            ],
        ),
        _ if contains(&haystack, "identity unknown") => (
            "Git identity is missing",
            "Git does not know what name/email to put on commits.".into(),
            vec!["WSwift now sets a local git identity automatically — just build again."],
        ),
        _ if contains(&haystack, "xtool") && (contains(&haystack, "not found") || contains(&haystack, "no such file")) => (
            "xtool isn't installed in WSL yet",
            "The xtool build tool is missing from your WSL distro.".into(),
            vec![
                "Open the Setup Wizard (Dashboard) step 4 and install xtool.",
                "Then re-run the Environment Doctor to confirm it is found.",
            ],
        ),
        _ if contains(&haystack, "swift") && (contains(&haystack, "not found") || contains(&haystack, "no such file") || contains(&haystack, "swiftly")) => (
            "Swift isn't available yet",
            "The Swift toolchain could not be found (on Windows, or inside WSL via swiftly).".into(),
            vec![
                "Open the Setup Wizard (Dashboard): step 1 installs Swift 6.4 in WSL, Windows packages need Swift for Windows.",
                "Then re-run the Environment Doctor.",
            ],
        ),
        _ if contains(&haystack, "wsl") && (contains(&haystack, "not installed") || contains(&haystack, "no such file") || contains(&haystack, "wsl.exe")) => (
            "WSL isn't available yet",
            "Windows Subsystem for Linux could not be started, so Linux tools (Swift, xtool) cannot run.".into(),
            vec![
                "Open the Setup Wizard (Dashboard) step 1 to install Ubuntu-24.04 for WSL2.",
                "If WSL is installed but broken, run 'wsl --update' in PowerShell, then restart WSwift.",
            ],
        ),
        _ if contains(&haystack, "permission denied") || contains(&haystack, "access is denied") => (
            "Permission denied",
            "Windows or Linux refused access. The step may need administrator permission, or the file is locked (OneDrive sync can lock files).".into(),
            vec![
                "Accept the Windows administrator (UAC) prompt if one appears.",
                "If the project is in OneDrive, move it to C:\\wswift-projects and try again.",
            ],
        ),
        _ if contains(&haystack, "usbipd") => (
            "Your iPhone isn't visible to WSL yet",
            "USB/IP passthrough is not sharing the iPhone with Linux.".into(),
            vec![
                "Click Attach to WSL in the right sidebar for your iPhone.",
                "If it says 'Not shared', click Bind first (needs administrator permission).",
            ],
        ),
        _ => (
            "Something went wrong",
            if err.message.trim().is_empty() {
                "WSwift hit an error while running this step.".into()
            } else {
                err.message.clone()
            },
            vec![
                "Try the step again.",
                "Use 'Copy for AI help' below and paste the result into your AI assistant for help debugging.",
            ],
        ),
    };

    let mut all_steps: Vec<String> = steps.iter().map(|s| s.to_string()).collect();
    for step in &err.steps {
        if !all_steps.contains(step) {
            all_steps.push(step.clone());
        }
    }

    TranslatedError {
        code: err.code.clone(),
        title: title.to_string(),
        cause,
        steps: all_steps,
        raw: err.raw.clone(),
    }
}

/// Text bundle for the panel's "Copy for AI help" button.
pub fn format_for_ai(err: &AppError) -> String {
    let t = translate_error(err);
    let mut out = format!(
        "WSwift error: {}\nCode: {}\nCause: {}\nFix steps:\n",
        t.title, t.code, t.cause
    );
    for (i, step) in t.steps.iter().enumerate() {
        out.push_str(&format!("{}. {}\n", i + 1, step));
    }
    if let Some(raw) = &t.raw {
        if !raw.trim().is_empty() {
            out.push_str(&format!("\nRaw output:\n{raw}"));
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn err(code: &str, message: &str, raw: Option<&str>) -> AppError {
        let mut e = AppError::new(code, message);
        if let Some(raw) = raw {
            e = e.with_raw(raw);
        }
        e
    }

    #[test]
    fn translates_git_remote_not_empty_by_code() {
        let t = translate_error(&err(
            "GIT_REMOTE_NOT_EMPTY",
            "The GitHub repo already has commits on 'main'.",
            Some("remote abc123"),
        ));
        assert_eq!(t.code, "GIT_REMOTE_NOT_EMPTY");
        assert!(t.title.contains("already has commits"), "{}", t.title);
        assert!(!t.steps.is_empty());
        assert_eq!(t.raw.as_deref(), Some("remote abc123"));
    }

    #[test]
    fn translates_github_auth_by_code() {
        let t401 = translate_error(&err(
            "GITHUB_401",
            "GitHub rejected your token (401).",
            None,
        ));
        assert!(t401.title.contains("sign-in"), "{}", t401.title);
        let t403 = translate_error(&err("GITHUB_403", "denied", None));
        assert!(
            t403.steps.iter().any(|s| s.contains("repo")),
            "{:?}",
            t403.steps
        );
        let t404 = translate_error(&err("GITHUB_404", "not found", None));
        assert!(t404.title.contains("not found"), "{}", t404.title);
    }

    #[test]
    fn translates_git_auth_failed_raw_pattern() {
        let t = translate_error(&err(
            "GIT_FAILED",
            "git -C C:\\proj push -u origin main failed with exit code 128.",
            Some("fatal: Authentication failed for 'https://github.com/o/r.git'"),
        ));
        assert!(t.title.contains("sign-in"), "{}", t.title);
        assert!(t.cause.contains("token"), "{}", t.cause);
    }

    #[test]
    fn translates_streamed_run_failures_from_raw_text() {
        let wsl = translate_error(&err(
            "RUN_FAILED",
            "wsl --install failed (exit code 1)",
            Some("wsl.exe: Windows Subsystem for Linux is not installed"),
        ));
        assert!(wsl.title.contains("WSL"), "{}", wsl.title);

        let xtool = translate_error(&err(
            "RUN_FAILED",
            "failed (exit code 127)",
            Some("bash: xtool: command not found"),
        ));
        assert!(xtool.title.contains("xtool"), "{}", xtool.title);

        let usb = translate_error(&err(
            "USBIPD_ATTACH_FAILED",
            "Could not attach device to WSL.",
            Some("usbipd: no devices found"),
        ));
        assert!(usb.title.contains("iPhone"), "{}", usb.title);
    }

    #[test]
    fn fallback_preserves_message_raw_and_existing_steps() {
        let e = err(
            "SOME_NEW_CODE",
            "The frobnicate exploded.",
            Some("stack trace"),
        )
        .with_steps(vec!["Turn it off and on again.".into()]);
        let t = translate_error(&e);
        assert_eq!(t.title, "Something went wrong");
        assert_eq!(t.cause, "The frobnicate exploded.");
        assert_eq!(t.raw.as_deref(), Some("stack trace"));
        assert!(t
            .steps
            .iter()
            .any(|s| s.contains("frobnicate") || s.contains("off and on")));
    }

    #[test]
    fn translates_local_ios_build_failures() {
        // Real Swift compiler diagnostic format: file:line:col: error: ...
        let compile = translate_error(&err(
            "RUN_FAILED",
            "xtool dev build --ipa failed (exit code 1)",
            Some("/mnt/c/Users/jojin/proj/Sources/HelloSwift/ContentView.swift:12:5: error: cannot find 'foo' in scope"),
        ));
        assert!(compile.title.contains("Swift compile"), "{}", compile.title);
        assert!(
            compile.cause.contains("ContentView.swift:12:5"),
            "{}",
            compile.cause
        );

        let sdk = translate_error(&err(
            "RUN_FAILED",
            "failed",
            Some("error: unable to find SDK 'iphoneos'"),
        ));
        assert!(sdk.title.contains("iOS SDK"), "{}", sdk.title);

        let pkg = translate_error(&err(
            "RUN_FAILED",
            "failed",
            Some("error: Could not find Package.swift in this directory or any of its parent directories."),
        ));
        assert!(pkg.title.contains("Package.swift"), "{}", pkg.title);

        let apple = translate_error(&err(
            "RUN_FAILED",
            "failed",
            Some("error: You are not logged in to Apple Developer Services"),
        ));
        assert!(apple.title.contains("Apple ID"), "{}", apple.title);
        assert!(
            apple.steps.iter().any(|s| s.contains("7 days")),
            "{:?}",
            apple.steps
        );

        // Existing rule: xtool itself missing.
        let xtool = translate_error(&err(
            "RUN_FAILED",
            "failed",
            Some("bash: xtool: command not found"),
        ));
        assert!(xtool.title.contains("xtool"), "{}", xtool.title);
    }

    #[test]
    fn translates_real_xtool_build_output_fixture() {
        // Verbatim excerpt of a real `xtool dev build --ipa` run (see the
        // fixture header): the OneDrive index-record write was denied.
        let sample = include_str!("../../../src/lib/fixtures/xtool-build-output.txt");
        let t = translate_error(&err(
            "RUN_FAILED",
            "xtool dev build --ipa failed (exit code 1)",
            Some(sample),
        ));
        assert!(
            t.title.to_ascii_lowercase().contains("permission"),
            "{}",
            t.title
        );
        assert!(t.raw.unwrap_or_default().contains("HelloSwift.ipa"));
    }

    #[test]
    fn translates_preview_failures() {
        let wf = translate_error(&err(
            "PREVIEW_WORKFLOW_MISSING",
            "The Cloud Preview workflow isn't on GitHub yet.",
            None,
        ));
        assert!(wf.title.contains("workflow"), "{}", wf.title);

        let no_art = translate_error(&err(
            "NO_PREVIEW_ARTIFACT",
            "No 'simulator-preview' artifact was uploaded for this run.",
            None,
        ));
        assert!(no_art.title.contains("screenshots"), "{}", no_art.title);

        let sim = translate_error(&err(
            "RUN_FAILED",
            "failed",
            Some("Unable to boot device in current state: Booted"),
        ));
        assert!(sim.title.contains("Simulator"), "{}", sim.title);
    }

    #[test]
    fn translates_checksum_mismatch() {
        let t = translate_error(&err(
            "RUN_FAILED",
            "InstallSwiftly failed (exit code 1)",
            Some("WSWIFT_CHECKSUM_MISMATCH: swiftly tarball sha256 abc != expected def"),
        ));
        assert!(t.title.contains("checksum"), "{}", t.title);
    }

    #[test]
    fn format_for_ai_includes_title_steps_and_raw() {
        let e = err("GITHUB_401", "bad token", Some("401 Unauthorized"));
        let text = format_for_ai(&e);
        assert!(text.contains("WSwift error:"), "{text}");
        assert!(text.contains("401"), "{text}");
        assert!(text.contains("Raw output:"), "{text}");
    }
}
