// SPDX-License-Identifier: AGPL-3.0-only
export interface PaletteCommand {
  id: string;
  label: string;
  group: string;
  keywords?: string;
  shortcut?: string;
  hint?: string;
  disabled?: boolean;
  run: () => void;
}

function isSubsequence(needle: string, haystack: string): boolean {
  let i = 0;
  for (const ch of haystack) {
    if (ch === needle[i]) i += 1;
    if (i >= needle.length) return true;
  }
  return needle.length === 0;
}

/**
 * Fuzzy-filters palette commands by label/group/keywords.
 * Rank 0: every whitespace-separated query token appears as a substring.
 * Rank 1: every token matches as a subsequence (e.g. "boc" -> "Build on Cloud").
 * Original order is preserved within each rank. Empty query returns all.
 */
export function filterCommands(
  commands: PaletteCommand[],
  query: string
): PaletteCommand[] {
  const tokens = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return [...commands];

  const ranked: { command: PaletteCommand; rank: number; index: number }[] = [];
  commands.forEach((command, index) => {
    const text = `${command.label} ${command.group} ${command.keywords ?? ""}`.toLowerCase();
    let rank: number | null = null;
    if (tokens.every((t) => text.includes(t))) {
      rank = 0;
    } else if (tokens.every((t) => isSubsequence(t, text))) {
      rank = 1;
    }
    if (rank !== null) ranked.push({ command, rank, index });
  });

  ranked.sort((a, b) => a.rank - b.rank || a.index - b.index);
  return ranked.map((r) => r.command);
}
