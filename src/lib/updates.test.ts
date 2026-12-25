import { describe, expect, it } from "vitest";
import {
  isMissingUpdateManifest,
  isNewerVersion,
  updateStatusText,
  type UpdateInfo,
} from "./updates";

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

describe("isMissingUpdateManifest", () => {
  it("recognizes a 404 latest.json fetch failure", () => {
    expect(isMissingUpdateManifest("failed to fetch latest.json: 404 Not Found")).toBe(true);
    expect(isMissingUpdateManifest(new Error("HTTP status 404"))).toBe(true);
    expect(isMissingUpdateManifest({ message: "release not found" })).toBe(true);
  });

  it("does not swallow real network or signing errors", () => {
    expect(isMissingUpdateManifest("error sending request: dns failure")).toBe(false);
    expect(isMissingUpdateManifest(new Error("signature verification failed"))).toBe(false);
    expect(isMissingUpdateManifest(null)).toBe(false);
    expect(isMissingUpdateManifest(1404)).toBe(false);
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
