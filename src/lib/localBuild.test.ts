import { describe, expect, it } from "vitest";
import type { DoctorCheckResult } from "./tauri";
import {
  cloudPreviewAvailability,
  localIosBuildAvailability,
  windowsSwiftAvailability,
} from "./localBuild";

function check(id: string, status: DoctorCheckResult["status"]): DoctorCheckResult {
  return { id, title: id, status, detail: "", fixAction: null };
}

const ALL_OK = [
  check("swift_wsl", "ok"),
  check("xtool_wsl", "ok"),
  check("ios_sdk", "ok"),
  check("swift_windows", "ok"),
];

describe("localIosBuildAvailability", () => {
  it("enables only when a project is active and Swift/xtool/iOS SDK are OK", () => {
    expect(localIosBuildAvailability(ALL_OK, true)).toEqual({ enabled: true, reason: null });
    expect(localIosBuildAvailability(ALL_OK, false).enabled).toBe(false);
  });

  it("names exactly what is failing", () => {
    const result = localIosBuildAvailability(
      [check("swift_wsl", "ok"), check("xtool_wsl", "missing"), check("ios_sdk", "error")],
      true
    );
    expect(result.enabled).toBe(false);
    expect(result.reason).toContain("xtool");
    expect(result.reason).toContain("iOS SDK");
    expect(result.reason).not.toContain("Swift (WSL)");
  });

  it("treats a missing check as not ready", () => {
    const result = localIosBuildAvailability([check("swift_wsl", "ok")], true);
    expect(result.enabled).toBe(false);
    expect(result.reason).toContain("xtool");
    expect(result.reason).toContain("iOS SDK");
  });
});

describe("cloudPreviewAvailability", () => {
  it("requires project, GitHub token and linked repo", () => {
    expect(cloudPreviewAvailability(true, true, true)).toEqual({
      enabled: true,
      reason: null,
    });
    expect(cloudPreviewAvailability(false, true, true).reason).toContain("project");
    expect(cloudPreviewAvailability(true, false, true).reason).toContain("token");
    expect(cloudPreviewAvailability(true, true, false).reason).toContain("repo");
  });
});

describe("windowsSwiftAvailability", () => {
  it("enables when swift_windows is OK", () => {
    expect(windowsSwiftAvailability(ALL_OK, true)).toEqual({ enabled: true, reason: null });
  });

  it("shows install help when Swift for Windows is missing", () => {
    const result = windowsSwiftAvailability(
      [check("swift_windows", "missing")],
      true
    );
    expect(result.enabled).toBe(false);
    expect(result.reason).toContain("swift.org");
  });
});
