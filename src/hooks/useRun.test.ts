// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, it, vi, beforeEach } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { RunExitEvent, RunLogEvent } from "@/lib/tauri";

type LogHandler = (event: RunLogEvent) => void;
type ExitHandler = (event: RunExitEvent) => void;

const mockUnlistenLog = vi.fn();
const mockUnlistenExit = vi.fn();
const mockStartRun = vi.fn();
const mockCancelRun = vi.fn();
const mockRecordRunStart = vi.fn();
const mockFinishRunHistory = vi.fn();

let capturedLogHandler: LogHandler | null = null;
let capturedExitHandler: ExitHandler | null = null;

vi.mock("@/lib/tauri", () => ({
  isAppError: (value: unknown) =>
    typeof value === "object" &&
    value !== null &&
    "code" in value &&
    "message" in value,
  startRun: (...args: unknown[]) => mockStartRun(...args),
  cancelRun: (...args: unknown[]) => mockCancelRun(...args),
  recordRunStart: (...args: unknown[]) => mockRecordRunStart(...args),
  finishRunHistory: (...args: unknown[]) => mockFinishRunHistory(...args),
  onRunLog: async (handler: LogHandler) => {
    capturedLogHandler = handler;
    return mockUnlistenLog;
  },
  onRunExit: async (handler: ExitHandler) => {
    capturedExitHandler = handler;
    return mockUnlistenExit;
  },
}));

import {
  capRunChunks,
  getRunTabStatus,
  shouldShowErrorPanel,
  useRun,
  type RunLogChunk,
} from "./useRun";

describe("useRun", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    capturedLogHandler = null;
    capturedExitHandler = null;
  });

  it("starts a run, streams log chunks, and marks exit", async () => {
    mockStartRun.mockResolvedValueOnce({ runId: "run-1", label: "ping 127.0.0.1" });
    const onChunk = vi.fn();
    const onClear = vi.fn();

    const { result } = renderHook(() => useRun());

    await waitFor(() => {
      expect(capturedLogHandler).not.toBeNull();
      expect(capturedExitHandler).not.toBeNull();
    });

    act(() => {
      result.current.subscribe({ onChunk, onClear });
    });

    await act(async () => {
      const id = await result.current.startRun({ kind: "DevPing" });
      expect(id).toBe("run-1");
    });

    expect(mockStartRun).toHaveBeenCalledWith({ kind: "DevPing" });
    expect(result.current.activeRunId).toBe("run-1");
    expect(result.current.runs).toHaveLength(1);
    expect(result.current.runs[0].status).toBe("running");

    act(() => {
      capturedLogHandler?.({
        runId: "run-1",
        stream: "stdout",
        lines: ["Reply from 127.0.0.1: bytes=32 time<1ms TTL=128"],
      });
    });

    expect(onChunk).toHaveBeenCalledWith("run-1", {
      stream: "stdout",
      lines: ["Reply from 127.0.0.1: bytes=32 time<1ms TTL=128"],
    });
    expect(result.current.getRunText("run-1")).toBe(
      "Reply from 127.0.0.1: bytes=32 time<1ms TTL=128"
    );

    act(() => {
      capturedExitHandler?.({ runId: "run-1", code: 0 });
    });

    expect(result.current.runs[0].status).toBe("exited");
    expect(result.current.runs[0].exitCode).toBe(0);
    expect(result.current.runs[0].finishedAt).not.toBeNull();
  });

  it("cancels a running process and invokes cancel_run", async () => {
    mockStartRun.mockResolvedValueOnce({ runId: "run-cancel", label: "ping" });
    mockCancelRun.mockResolvedValueOnce(undefined);

    const { result } = renderHook(() => useRun());

    await act(async () => {
      await result.current.startRun({ kind: "DevPing" });
    });

    await act(async () => {
      await result.current.cancelRun("run-cancel");
    });

    expect(mockCancelRun).toHaveBeenCalledWith("run-cancel");
    expect(result.current.runs[0].status).toBe("cancelled");

    // Exit event arriving after cancel preserves cancelled status
    act(() => {
      capturedExitHandler?.({ runId: "run-cancel", code: 1 });
    });
    expect(result.current.runs[0].status).toBe("cancelled");
  });

  it("clears run output and notifies subscribers", async () => {
    mockStartRun.mockResolvedValueOnce({ runId: "run-clear", label: "ping" });
    const onChunk = vi.fn();
    const onClear = vi.fn();

    const { result } = renderHook(() => useRun());

    await waitFor(() => {
      expect(capturedLogHandler).not.toBeNull();
    });

    act(() => {
      result.current.subscribe({ onChunk, onClear });
    });

    await act(async () => {
      await result.current.startRun({ kind: "DevPing" });
    });

    act(() => {
      capturedLogHandler?.({
        runId: "run-clear",
        stream: "stdout",
        lines: ["line 1", "line 2"],
      });
    });

    expect(result.current.getRunText("run-clear")).toBe("line 1\nline 2");

    act(() => {
      result.current.clearRun("run-clear");
    });

    expect(result.current.getRunText("run-clear")).toBe("");
    expect(onClear).toHaveBeenCalledWith("run-clear");
  });

  it("surfaces AppError when start_run fails", async () => {
    mockStartRun.mockRejectedValueOnce({
      code: "NEEDS_UBUNTU",
      message: "Install and configure Ubuntu-24.04 in the Setup Wizard first.",
      raw: null,
      steps: [],
    });

    const { result } = renderHook(() => useRun());

    await act(async () => {
      const id = await result.current.startRun({ kind: "InstallSwiftly" });
      expect(id).toBeNull();
    });

    expect(result.current.error?.code).toBe("NEEDS_UBUNTU");
    expect(result.current.runs).toHaveLength(0);

    act(() => {
      result.current.clearError();
    });
    expect(result.current.error).toBeNull();
  });

  it("appends a direct IPC error as a finished log run", async () => {
    const { result } = renderHook(() => useRun());

    let runId = "";
    act(() => {
      runId = result.current.appendLogRun(
        "Cloud Mac build failed",
        "git push failed with exit code 128\nfatal: Authentication failed"
      );
    });

    expect(runId.length).toBeGreaterThan(0);
    expect(result.current.activeRunId).toBe(runId);
    expect(result.current.runs).toHaveLength(1);
    expect(result.current.runs[0].status).toBe("exited");
    expect(result.current.getRunText(runId)).toBe(
      "git push failed with exit code 128\nfatal: Authentication failed"
    );
  });

  it("maps stored history status to the correct tab status", () => {
    // Regression: a successful past run opened from Build history showed a
    // red "failed (exit code unknown)" tab because its exit code was null.
    expect(
      getRunTabStatus({ status: "exited", exitCode: null, historyStatus: "success" })
    ).toBe("success");
    expect(
      getRunTabStatus({ status: "exited", exitCode: 0, historyStatus: "success" })
    ).toBe("success");
    expect(
      getRunTabStatus({ status: "cancelled", exitCode: null, historyStatus: "cancelled" })
    ).toBe("cancelled");
    expect(
      getRunTabStatus({ status: "exited", exitCode: 128, historyStatus: "failed" })
    ).toBe("failed");
    expect(
      getRunTabStatus({ status: "exited", exitCode: null, historyStatus: "failed" })
    ).toBe("failed");

    // Live runs without a stored status fall back to the exit code.
    expect(getRunTabStatus({ status: "running", exitCode: null })).toBe("running");
    expect(getRunTabStatus({ status: "exited", exitCode: 0 })).toBe("success");
    expect(getRunTabStatus({ status: "exited", exitCode: 1 })).toBe("failed");
    expect(getRunTabStatus({ status: "cancelled", exitCode: null })).toBe("cancelled");
  });

  it("shows the Fix-it panel only for failed runs with error text", () => {
    const success = { status: "exited" as const, exitCode: null, historyStatus: "success" };
    const cancelled = { status: "cancelled" as const, exitCode: null, historyStatus: "cancelled" };
    const failed = { status: "exited" as const, exitCode: 128, historyStatus: "failed" };

    expect(shouldShowErrorPanel(success, "fatal: something")).toBe(false);
    expect(shouldShowErrorPanel(cancelled, "fatal: something")).toBe(false);
    expect(shouldShowErrorPanel(failed, "fatal: Authentication failed")).toBe(true);
    expect(shouldShowErrorPanel(failed, "")).toBe(false);
    expect(shouldShowErrorPanel(failed, "   \n ")).toBe(false);
    expect(shouldShowErrorPanel(failed, null)).toBe(false);
    expect(shouldShowErrorPanel(failed, undefined)).toBe(false);
    // Live (non-history) runs follow the same rule.
    expect(shouldShowErrorPanel({ status: "exited", exitCode: 1 }, "boom")).toBe(true);
    expect(shouldShowErrorPanel({ status: "exited", exitCode: 0 }, "boom")).toBe(false);
  });

  it("appends a past successful run with its stored status and exit code", async () => {
    const { result } = renderHook(() => useRun());

    let runId = "";
    act(() => {
      runId = result.current.appendLogRun(
        "Cloud Mac build — MyApp",
        "Cloud Mac build — MyApp\nStatus: success",
        { historyStatus: "success", exitCode: 0 }
      );
    });

    const record = result.current.runs.find((r) => r.runId === runId);
    expect(record).toBeDefined();
    expect(record?.historyStatus).toBe("success");
    expect(record?.exitCode).toBe(0);
    expect(record && getRunTabStatus(record)).toBe("success");
    expect(record && shouldShowErrorPanel(record, result.current.getRunText(runId))).toBe(false);
  });

  it("caps retained log chunks at 5000 lines dropping oldest", () => {
    const chunk = (from: number, count: number): RunLogChunk => ({
      stream: "stdout",
      lines: Array.from({ length: count }, (_, i) => `line-${from + i}`),
    });
    const capped = capRunChunks([chunk(0, 3000), chunk(3000, 3000)]);
    const all = capped.flatMap((c) => c.lines);
    expect(all.length).toBe(5000);
    expect(all[0]).toBe("line-1000");
    expect(all[all.length - 1]).toBe("line-5999");

    // Under the cap: unchanged.
    const small = [chunk(0, 3)];
    expect(capRunChunks(small)).toBe(small);
  });

  it("cleans up event listeners on unmount", async () => {
    const { unmount } = renderHook(() => useRun());

    await waitFor(() => {
      expect(capturedLogHandler).not.toBeNull();
      expect(capturedExitHandler).not.toBeNull();
    });

    unmount();

    expect(mockUnlistenLog).toHaveBeenCalledTimes(1);
    expect(mockUnlistenExit).toHaveBeenCalledTimes(1);
  });
});
