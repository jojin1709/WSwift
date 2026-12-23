/** Parses Swift compiler diagnostics out of a build log so the UI can show
 * a clickable Problems list. Pure functions only (unit-tested). */

export interface SwiftProblem {
  /** Windows path (converted from /mnt/c/...), or "<unknown>". */
  file: string;
  line: number;
  column: number;
  severity: "error" | "warning";
  message: string;
}

const ANSI_RE = /\x1b\[[0-9;]*m/g;
// file:line[:col]: error|warning|note: message
const DIAG_RE = /^(.+?):(\d+)(?::(\d+))?:\s*(error|warning|note):\s*(.*)$/;

/** `/mnt/c/Users/x` -> `C:\Users\x` (drive letter upper-cased, `/` -> `\`).
 * Anything that isn't a WSL drive mount is returned unchanged. */
export function wslPathToWindows(path: string): string {
  const match = path.match(/^\/mnt\/([a-zA-Z])\/(.*)$/);
  if (!match) return path;
  return `${match[1].toUpperCase()}:\\${match[2].replace(/\//g, "\\")}`;
}

/** Extracts error/warning diagnostics, de-duplicated, in log order.
 * ANSI colors are stripped; `<unknown>` locations are kept (not clickable). */
export function parseSwiftDiagnostics(logText: string): SwiftProblem[] {
  const problems: SwiftProblem[] = [];
  const seen = new Set<string>();

  for (const rawLine of logText.split(/\r?\n|\r/)) {
    const line = rawLine.replace(ANSI_RE, "").trim();
    const match = line.match(DIAG_RE);
    if (!match) continue;
    const [, rawFile, lineNo, colNo, severity, message] = match;
    if (severity === "note") continue;
    // Swift sometimes prefixes the path with its own "error:"/"warning:"
    // (e.g. inside ANSI-colored lines) — strip it so duplicates collapse.
    const cleanedFile = rawFile.trim().replace(/^(error|warning|note):\s*/i, "");
    const file = wslPathToWindows(cleanedFile);
    const parsedLine = Number(lineNo);
    const parsedCol = colNo ? Number(colNo) : 1;
    if (!Number.isFinite(parsedLine)) continue;
    const key = `${file}:${parsedLine}:${parsedCol}:${message}`;
    if (seen.has(key)) continue;
    seen.add(key);
    problems.push({
      file,
      line: parsedLine,
      column: Number.isFinite(parsedCol) ? parsedCol : 1,
      severity: severity as "error" | "warning",
      message: message.trim(),
    });
  }
  return problems;
}

/** Only real source files at a real line can be opened in the editor. */
export function isOpenableProblem(problem: SwiftProblem): boolean {
  if (problem.line <= 0) return false;
  if (problem.file === "<unknown>" || problem.file.trim().length === 0) return false;
  return /\.(swift|yml|yaml|json|md|txt|toml)$/i.test(problem.file);
}

/** Short label for the Problems list, e.g. `ContentView.swift:12:5`. */
export function problemLocationLabel(problem: SwiftProblem): string {
  const base = problem.file.split(/[\\/]/).pop() ?? problem.file;
  return `${base}:${problem.line}:${problem.column}`;
}
