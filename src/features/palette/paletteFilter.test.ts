// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, it, vi } from "vitest";
import { filterCommands, type PaletteCommand } from "./paletteFilter";

function cmd(id: string, label: string, group = "Go", extra: Partial<PaletteCommand> = {}): PaletteCommand {
  return { id, label, group, run: vi.fn(), ...extra };
}

const COMMANDS: PaletteCommand[] = [
  cmd("go-dashboard", "Go to Dashboard"),
  cmd("go-cloud", "Go to Cloud", "Go", { keywords: "build mac github actions" }),
  cmd("build-cloud", "Build on Cloud Mac", "Actions"),
  cmd("recheck", "Re-check Doctor", "Actions", { keywords: "environment checks refresh" }),
  cmd("vscode", "Open in VS Code", "Actions"),
  cmd("logs", "Toggle logs", "View", { shortcut: "Ctrl+`" }),
];

describe("filterCommands", () => {
  it("returns all commands for an empty query", () => {
    expect(filterCommands(COMMANDS, "").map((c) => c.id)).toEqual(
      COMMANDS.map((c) => c.id)
    );
    expect(filterCommands(COMMANDS, "   ").length).toBe(COMMANDS.length);
  });

  it("matches substrings across label, group and keywords", () => {
    expect(filterCommands(COMMANDS, "cloud").map((c) => c.id)).toEqual([
      "go-cloud",
      "build-cloud",
    ]);
    expect(filterCommands(COMMANDS, "actions").map((c) => c.id)).toEqual([
      "go-cloud",
      "build-cloud",
      "recheck",
      "vscode",
    ]);
    expect(filterCommands(COMMANDS, "doctor").map((c) => c.id)).toEqual(["recheck"]);
  });

  it("matches multi-token queries", () => {
    // "Go to Cloud" also matches via its keywords ("build mac ...").
    expect(filterCommands(COMMANDS, "build cloud").map((c) => c.id)).toEqual([
      "go-cloud",
      "build-cloud",
    ]);
    expect(filterCommands(COMMANDS, "toggle logs").map((c) => c.id)).toEqual(["logs"]);
  });

  it("falls back to subsequence (fuzzy) matching", () => {
    // "boc" is not a substring of "Build on Cloud Mac" but is a subsequence.
    expect(filterCommands(COMMANDS, "boc").map((c) => c.id)).toContain("build-cloud");
    expect(filterCommands(COMMANDS, "vsc").map((c) => c.id)).toContain("vscode");
  });

  it("ranks substring matches before fuzzy-only matches", () => {
    const results = filterCommands(COMMANDS, "cod");
    // "code" (in VS Code label) is a substring match; nothing else should outrank it.
    expect(results[0]?.id).toBe("vscode");
  });

  it("is case-insensitive and returns nothing when nothing matches", () => {
    expect(filterCommands(COMMANDS, "CLOUD").length).toBeGreaterThan(0);
    expect(filterCommands(COMMANDS, "zzzzqqqq")).toEqual([]);
  });
});
