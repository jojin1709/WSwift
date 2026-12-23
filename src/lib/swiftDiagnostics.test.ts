import { describe, expect, it } from "vitest";
import {
  isOpenableProblem,
  parseSwiftDiagnostics,
  problemLocationLabel,
  wslPathToWindows,
} from "./swiftDiagnostics";

import REAL_SAMPLE from "./fixtures/xtool-build-output.txt?raw";

describe("wslPathToWindows", () => {
  it("converts WSL drive mounts to Windows paths", () => {
    expect(wslPathToWindows("/mnt/c/Users/jojin/proj/Main.swift")).toBe(
      "C:\\Users\\jojin\\proj\\Main.swift"
    );
    expect(wslPathToWindows("/mnt/d/SDKs/Xcode.xip")).toBe("D:\\SDKs\\Xcode.xip");
  });

  it("leaves non-mount paths unchanged", () => {
    expect(wslPathToWindows("/home/jojoubu/app.swift")).toBe("/home/jojoubu/app.swift");
    expect(wslPathToWindows("C:\\already\\windows.swift")).toBe("C:\\already\\windows.swift");
    expect(wslPathToWindows("<unknown>")).toBe("<unknown>");
  });
});

describe("parseSwiftDiagnostics", () => {
  it("parses file:line:col diagnostics, stripping ANSI and skipping notes", () => {
    const log = [
      "\u001b[1;31merror: \u001b[0m/mnt/c/proj/Sources/App/Main.swift:12:5: error: cannot find 'foo' in scope",
      "/mnt/c/proj/Sources/App/Main.swift:12:5: error: cannot find 'foo' in scope",
      "/mnt/c/proj/Sources/App/Other.swift:3:1: warning: unused variable 'x'",
      "/mnt/c/proj/Sources/App/Main.swift:20:2: note: did you mean 'bar'?",
    ].join("\n");

    const problems = parseSwiftDiagnostics(log);
    expect(problems).toHaveLength(2); // duplicate line de-duplicated, note skipped
    expect(problems[0]).toMatchObject({
      file: "C:\\proj\\Sources\\App\\Main.swift",
      line: 12,
      column: 5,
      severity: "error",
      message: "cannot find 'foo' in scope",
    });
    expect(problems[1]).toMatchObject({ severity: "warning", line: 3 });
    expect(problemLocationLabel(problems[0])).toBe("Main.swift:12:5");
    expect(isOpenableProblem(problems[0])).toBe(true);
  });

  it("ignores progress lines and non-diagnostic text", () => {
    const log = [
      "[2%/7] HelloSwift-App-product",
      "Build complete! (23.06 secs)",
      "Wrote to /mnt/c/proj/xtool/HelloSwift.ipa",
      "Command line: cd /mnt/c/proj/xtool",
    ].join("\n");
    expect(parseSwiftDiagnostics(log)).toEqual([]);
  });

  it("parses the real captured xtool output (step 0 fixture)", () => {
    const problems = parseSwiftDiagnostics(REAL_SAMPLE);

    // The real attempt-1 failure: an index-record write denied inside OneDrive.
    const indexRecord = problems.find((p) =>
      p.message.includes("writing index record file")
    );
    expect(indexRecord).toBeDefined();
    expect(indexRecord?.file).toBe("<unknown>");
    expect(indexRecord?.message).toContain("Permission denied");
    // <unknown>:0 can never be opened in the editor.
    expect(isOpenableProblem(indexRecord!)).toBe(false);

    // No false positives from progress/success lines.
    expect(problems.every((p) => p.message.length > 0)).toBe(true);
    expect(problems.some((p) => p.message.includes("Build complete"))).toBe(false);

    // Real /mnt paths in the sample convert to Windows paths.
    expect(
      wslPathToWindows(
        "/mnt/c/Users/jojin/OneDrive/Pictures/wswift-projects/HelloSwift/xtool/HelloSwift.ipa"
      )
    ).toBe(
      "C:\\Users\\jojin\\OneDrive\\Pictures\\wswift-projects\\HelloSwift\\xtool\\HelloSwift.ipa"
    );
  });
});
