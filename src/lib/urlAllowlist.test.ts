// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, it } from "vitest";
import { isAllowedExternalUrl } from "./urlAllowlist";

describe("isAllowedExternalUrl", () => {
  it("allows the hosts WSwift actually links to", () => {
    expect(isAllowedExternalUrl("https://github.com/jojin1709/WSwift")).toBe(true);
    expect(isAllowedExternalUrl("https://github.com/settings/tokens")).toBe(true);
    expect(isAllowedExternalUrl("https://xcodereleases.com/")).toBe(true);
    expect(isAllowedExternalUrl("https://www.swift.org/install/windows/")).toBe(true);
    expect(isAllowedExternalUrl("https://download.swift.org/swiftly/linux/swiftly-aarch64.tar.gz")).toBe(true);
    expect(isAllowedExternalUrl("https://visualstudio.microsoft.com/visual-cpp-build-tools/")).toBe(true);
    expect(isAllowedExternalUrl("https://www.linkedin.com/in/jojin-john/")).toBe(true);
    expect(isAllowedExternalUrl("https://developer.apple.com/download/")).toBe(true);
  });

  it("rejects lookalike and userinfo tricks", () => {
    expect(isAllowedExternalUrl("https://github.com.evil.example/phish")).toBe(false);
    expect(isAllowedExternalUrl("https://evilgithub.com/")).toBe(false);
    expect(isAllowedExternalUrl("https://github.com@evil.example/")).toBe(false);
    expect(isAllowedExternalUrl("https://user:pass@github.com/")).toBe(false);
  });

  it("rejects non-https schemes and garbage", () => {
    expect(isAllowedExternalUrl("http://github.com/jojin1709/WSwift")).toBe(false);
    expect(isAllowedExternalUrl("javascript:alert(1)")).toBe(false);
    expect(isAllowedExternalUrl("file:///C:/Windows/System32/cmd.exe")).toBe(false);
    expect(isAllowedExternalUrl("not a url")).toBe(false);
    expect(isAllowedExternalUrl("")).toBe(false);
  });
});
