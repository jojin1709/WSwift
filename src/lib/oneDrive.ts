import type { AppError } from "./tauri";

/** Default local folder recommended instead of OneDrive. */
export const RECOMMENDED_PROJECTS_DIR = "C:\\wswift-projects";

/** True when any path segment is a OneDrive folder (`OneDrive`,
 * `OneDrive - Personal`, ...). Handles verbatim `\\?\` prefixes and / or \. */
export function isInsideOneDrive(path: string): boolean {
  const cleaned = path.replace(/^\\\\\?\\/, "").replace(/\//g, "\\").toLowerCase();
  return cleaned
    .split("\\")
    .some(
      (segment) =>
        segment === "onedrive" ||
        segment.startsWith("onedrive ") ||
        segment.startsWith("onedrive-")
    );
}

/** Pre-build warning shown (toast + Fix-it panel) before local/cloud builds
 * when the project lives in OneDrive. Returns null for local folders. */
export function oneDriveWarning(path: string): AppError | null {
  if (!isInsideOneDrive(path)) return null;
  return {
    code: "PROJECT_ONEDRIVE",
    message: `This project lives inside OneDrive (${path}). OneDrive syncing and file locking can break git, SwiftPM and WSL builds.`,
    raw: path,
    steps: [
      `Click Move project to copy it to ${RECOMMENDED_PROJECTS_DIR} (build output like .build/ and xtool/ is skipped; the old folder is kept untouched).`,
      "The project record is updated automatically — nothing else to clean up.",
      "Re-run the build after the move.",
    ],
  };
}
