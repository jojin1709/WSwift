/** Pure helpers for the in-app updater UI (unit-tested). */

export interface UpdateInfo {
  currentVersion: string;
  version: string;
  date: string | null;
}

/** Compares dotted numeric versions (0.3.0 < 0.3.1 < 0.10.0). */
export function isNewerVersion(candidate: string, current: string): boolean {
  const parse = (v: string) =>
    v
      .trim()
      .replace(/^v/i, "")
      .split(".")
      .map((part) => Number.parseInt(part, 10) || 0);
  const a = parse(candidate);
  const b = parse(current);
  const len = Math.max(a.length, b.length);
  for (let i = 0; i < len; i += 1) {
    const x = a[i] ?? 0;
    const y = b[i] ?? 0;
    if (x !== y) return x > y;
  }
  return false;
}

/**
 * True when the updater fetch failed because no update manifest exists
 * at the endpoint yet (HTTP 404 from `latest.json`) — i.e. no signed
 * release has been published, rather than a network problem. Callers
 * treat this as "up to date" instead of surfacing a scary error.
 */
export function isMissingUpdateManifest(error: unknown): boolean {
  const message =
    typeof error === "string"
      ? error
      : error instanceof Error
        ? error.message
        : error && typeof error === "object" && "message" in error
          ? String((error as { message: unknown }).message ?? "")
          : "";
  return /(?:^|\D)404(?:\D|$)/.test(message) || /not found/i.test(message);
}

/** One-line status for Settings → About. */
export function updateStatusText(
  state: "idle" | "checking" | "uptodate" | "available" | "error",
  info: UpdateInfo | null,
  errorMessage?: string | null
): string {
  switch (state) {
    case "checking":
      return "Checking for updates…";
    case "uptodate":
      return info ? `You're on the latest version (v${info.currentVersion}).` : "You're up to date.";
    case "available":
      return info
        ? `Update available: v${info.version}${info.date ? ` (${info.date})` : ""}.`
        : "Update available.";
    case "error":
      return errorMessage ?? "Could not check for updates.";
    default:
      return "";
  }
}
