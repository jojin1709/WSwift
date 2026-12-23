// SPDX-License-Identifier: AGPL-3.0-only
/**
 * Hosts the in-app opener is allowed to open in the user's browser.
 * Mirrors the Tauri capability scope in
 * `src-tauri/capabilities/default.json` (defense in depth: the typed
 * wrapper checks here, Tauri enforces its scope as the backstop).
 * Keep the two lists in sync.
 */
export const ALLOWED_EXTERNAL_HOSTS: readonly string[] = [
  "github.com",
  "api.github.com",
  "developer.apple.com",
  "xcodereleases.com",
  "swift.org",
  "www.swift.org",
  "download.swift.org",
  "visualstudio.microsoft.com",
  "linkedin.com",
  "www.linkedin.com",
];

export function isAllowedExternalUrl(rawUrl: string): boolean {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return false;
  }
  if (url.protocol !== "https:") return false;
  if (url.username.length > 0 || url.password.length > 0) return false;
  return ALLOWED_EXTERNAL_HOSTS.includes(url.hostname.toLowerCase());
}
