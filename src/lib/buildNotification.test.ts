import { describe, expect, it } from "vitest";
import {
  buildNotificationText,
  shouldNotifyBuildFinished,
} from "./buildNotification";

describe("shouldNotifyBuildFinished", () => {
  const base = { enabled: true, windowFocused: false } as const;

  it("notifies for every outcome when enabled and unfocused", () => {
    expect(shouldNotifyBuildFinished({ ...base, outcome: "success" })).toBe(true);
    expect(shouldNotifyBuildFinished({ ...base, outcome: "failed" })).toBe(true);
    expect(shouldNotifyBuildFinished({ ...base, outcome: "cancelled" })).toBe(true);
  });

  it("stays silent when the toggle is off", () => {
    expect(
      shouldNotifyBuildFinished({ enabled: false, windowFocused: false, outcome: "success" })
    ).toBe(false);
  });

  it("stays silent while the window is focused", () => {
    expect(
      shouldNotifyBuildFinished({ enabled: true, windowFocused: true, outcome: "failed" })
    ).toBe(false);
  });
});

describe("buildNotificationText", () => {
  it("names the outcome and keeps the detail", () => {
    expect(buildNotificationText("success", "IPA ready").title).toContain("succeeded");
    expect(buildNotificationText("failed", "git push failed").title).toContain("failed");
    expect(buildNotificationText("cancelled", "stopped").title).toContain("cancelled");
    expect(buildNotificationText("success", "IPA ready").body).toBe("IPA ready");
  });
});
