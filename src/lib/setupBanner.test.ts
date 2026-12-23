// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, it } from "vitest";
import { shouldShowSetupBanner, type SetupBannerInput } from "./setupBanner";

const base: SetupBannerInput = {
  settingsLoaded: true,
  checksLoaded: true,
  requiredFailures: 2,
  wizardCompleted: false,
  setupBannerDismissed: false,
};

describe("shouldShowSetupBanner (first-run flow)", () => {
  it("shows on a fresh install with failing required checks", () => {
    expect(shouldShowSetupBanner(base)).toBe(true);
  });

  it("hides while settings or checks are still loading (no flash)", () => {
    expect(shouldShowSetupBanner({ ...base, settingsLoaded: false })).toBe(false);
    expect(shouldShowSetupBanner({ ...base, checksLoaded: false })).toBe(false);
  });

  it("hides when all required checks pass", () => {
    expect(shouldShowSetupBanner({ ...base, requiredFailures: 0 })).toBe(false);
  });

  it("hides forever after the wizard was completed", () => {
    expect(shouldShowSetupBanner({ ...base, wizardCompleted: true })).toBe(false);
  });

  it("hides after dismissal even though setup is incomplete", () => {
    expect(shouldShowSetupBanner({ ...base, setupBannerDismissed: true })).toBe(false);
  });
});
