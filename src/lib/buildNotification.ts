export type BuildOutcome = "success" | "failed" | "cancelled";

export interface BuildNotificationInput {
  /** Settings toggle (defaults to on when never set). */
  enabled: boolean;
  /** Only notify when the WSwift window is not focused. */
  windowFocused: boolean;
  outcome: BuildOutcome;
}

/** Gate for the "build finished" Windows notification. */
export function shouldNotifyBuildFinished(input: BuildNotificationInput): boolean {
  if (!input.enabled) return false;
  if (input.windowFocused) return false;
  return (
    input.outcome === "success" ||
    input.outcome === "failed" ||
    input.outcome === "cancelled"
  );
}

/** Title/body for the notification. */
export function buildNotificationText(
  outcome: BuildOutcome,
  detail: string
): { title: string; body: string } {
  switch (outcome) {
    case "success":
      return { title: "WSwift: build succeeded", body: detail };
    case "failed":
      return { title: "WSwift: build failed", body: detail };
    case "cancelled":
      return { title: "WSwift: build cancelled", body: detail };
  }
}
