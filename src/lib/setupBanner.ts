// SPDX-License-Identifier: AGPL-3.0-only
export interface SetupBannerInput {
  settingsLoaded: boolean;
  checksLoaded: boolean;
  requiredFailures: number;
  wizardCompleted: boolean;
  setupBannerDismissed: boolean;
}

/**
 * First-run "Finish setup" banner rule: show only once settings and Doctor
 * checks have loaded, when required checks are failing, the wizard was
 * never completed, and the user hasn't dismissed the banner.
 */
export function shouldShowSetupBanner(input: SetupBannerInput): boolean {
  return (
    input.settingsLoaded &&
    input.checksLoaded &&
    input.requiredFailures > 0 &&
    !input.wizardCompleted &&
    !input.setupBannerDismissed
  );
}
