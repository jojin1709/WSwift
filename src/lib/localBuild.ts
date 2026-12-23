import type { DoctorCheckResult } from "./tauri";

export interface BuildAvailability {
  enabled: boolean;
  reason: string | null;
}

const LOCAL_IOS_REQUIRED: { id: string; label: string }[] = [
  { id: "swift_wsl", label: "Swift (WSL)" },
  { id: "xtool_wsl", label: "xtool" },
  { id: "ios_sdk", label: "iOS SDK" },
];

function failingLabels(
  checks: DoctorCheckResult[],
  required: { id: string; label: string }[]
): string[] {
  return required
    .filter((req) => {
      const check = checks.find((c) => c.id === req.id);
      return !check || check.status !== "ok";
    })
    .map((req) => req.label);
}

/**
 * "Build iOS app locally" is enabled only when a project is active and the
 * Doctor shows Swift (WSL), xtool and the iOS SDK all OK; otherwise the
 * reason names exactly what to fix.
 */
export function localIosBuildAvailability(
  checks: DoctorCheckResult[],
  hasProject: boolean
): BuildAvailability {
  if (!hasProject) {
    return { enabled: false, reason: "Select a project first" };
  }
  const failing = failingLabels(checks, LOCAL_IOS_REQUIRED);
  if (failing.length > 0) {
    return {
      enabled: false,
      reason: `Fix ${failing.join(", ")} in the Environment Doctor first`,
    };
  }
  return { enabled: true, reason: null };
}

/**
 * "Preview in cloud" (simulator screenshots on a macOS runner) needs an
 * active project, a saved GitHub token, and a linked repo.
 */
export function cloudPreviewAvailability(
  hasProject: boolean,
  authenticated: boolean,
  hasRepo: boolean
): BuildAvailability {
  if (!hasProject) {
    return { enabled: false, reason: "Select a project first" };
  }
  if (!authenticated) {
    return { enabled: false, reason: "Save a GitHub token on the Cloud page first" };
  }
  if (!hasRepo) {
    return { enabled: false, reason: "Link a GitHub repo on the Cloud page first" };
  }
  return { enabled: true, reason: null };
}

/**
 * "Run on Windows" needs the native Swift for Windows toolchain; when it is
 * missing the UI shows install help instead of a dead button.
 */
export function windowsSwiftAvailability(
  checks: DoctorCheckResult[],
  hasProject: boolean
): BuildAvailability {
  if (!hasProject) {
    return { enabled: false, reason: "Select a project first" };
  }
  const swiftWindows = checks.find((c) => c.id === "swift_windows");
  if (!swiftWindows || swiftWindows.status !== "ok") {
    return {
      enabled: false,
      reason:
        "Swift for Windows isn't installed. Install it from swift.org, then re-check the Doctor.",
    };
  }
  return { enabled: true, reason: null };
}
