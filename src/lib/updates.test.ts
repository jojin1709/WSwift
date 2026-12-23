import { describe, expect, it } from "vitest";
import { isNewerVersion, updateStatusText, type UpdateInfo } from "./updates";

describe("isNewerVersion", () => {
  it("compares numeric dotted versions", () => {
    expect(isNewerVersion("0.3.1", "0.3.0")).toBe(true);
    expect(isNewerVersion("0.10.0", "0.9.9")).toBe(true);
    expect(isNewerVersion("1.0.0", "0.99.99")).toBe(true);
    expect(isNewerVersion("0.3.0", "0.3.0")).toBe(false);
    expect(isNewerVersion("0.2.9", "0.3.0")).toBe(false);
    expect(isNewerVersion("v0.4.0", "0.3.0")).toBe(true);
  });
});

describe("updateStatusText", () => {
  const info: UpdateInfo = { currentVersion: "0.3.0", version: "0.4.0", date: "2026-12-24" };

  it("renders each state", () => {
    expect(updateStatusText("checking", null)).toContain("Checking");
    expect(updateStatusText("uptodate", info)).toContain("latest version");
    expect(updateStatusText("available", info)).toContain("v0.4.0");
    expect(updateStatusText("available", info)).toContain("2026-12-24");
    expect(updateStatusText("error", null, "offline")).toBe("offline");
    expect(updateStatusText("idle", null)).toBe("");
  });
});
