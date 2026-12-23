// SPDX-License-Identifier: AGPL-3.0-only
import { useCallback, useEffect, useRef, useState } from "react";
import {
  cancelRun as ipcCancelRun,
  finishRunHistory as ipcFinishRunHistory,
  isAppError,
  onRunExit,
  onRunLog,
  recordRunStart as ipcRecordRunStart,
  startRun as ipcStartRun,
  type AppError,
  type FinishRunRequest,
  type RecordRunRequest,
  type StartRunRequest,
  type StreamKind,
} from "@/lib/tauri";

function recordStartQuietly(request: RecordRunRequest): void {
  try {
    void ipcRecordRunStart?.(request)?.catch(() => {});
  } catch {
    // History recording is best-effort (unavailable outside Tauri runtime).
  }
}

function finishQuietly(request: FinishRunRequest): void {
  try {
    void ipcFinishRunHistory?.(request)?.catch(() => {});
  } catch {
    // History recording is best-effort (unavailable outside Tauri runtime).
  }
}

export type RunStatus = "running" | "exited" | "cancelled";

export interface RunLogChunk {
  stream: StreamKind;
  lines: string[];
}

export interface RunRecord {
  runId: string;
  label: string;
  status: RunStatus;
  exitCode: number | null;
  startedAt: number;
  finishedAt: number | null;
  chunks: RunLogChunk[];
  /** Stored history status for synthetic tabs opened from past runs
   * ("success" | "failed" | "cancelled" | "running"). When present it is
   * authoritative for the tab colour and the Fix-it panel visibility. */
  historyStatus?: string;
}

export type RunTabStatus = "running" | "success" | "failed" | "cancelled";

/** Maps a run record to its tab status. A stored history status (from the
 * runs table) always wins; live runs fall back to status + exit code.
 * A successful stored run is "success" even when its exit code is null. */
export function getRunTabStatus(
  run: Pick<RunRecord, "status" | "exitCode" | "historyStatus">
): RunTabStatus {
  switch (run.historyStatus) {
    case "success":
      return "success";
    case "failed":
      return "failed";
    case "cancelled":
      return "cancelled";
    case "running":
      return "running";
  }
  if (run.status === "running") return "running";
  if (run.status === "cancelled") return "cancelled";
  return run.exitCode === 0 ? "success" : "failed";
}

/** The Fix-it panel shows only for failed runs that have error text. */
export function shouldShowErrorPanel(
  run: Pick<RunRecord, "status" | "exitCode" | "historyStatus">,
  errorText: string | null | undefined
): boolean {
  return (
    getRunTabStatus(run) === "failed" &&
    typeof errorText === "string" &&
    errorText.trim().length > 0
  );
}

/** Maximum log lines retained per run in memory (drop-oldest). Mirrors
 * the Rust-side cap in `services/runner.rs` (security review M5). */
export const MAX_RETAINED_LOG_LINES = 5000;

/** Trims log chunks to the newest `maxLines` lines, dropping oldest. */
export function capRunChunks(
  chunks: RunLogChunk[],
  maxLines: number = MAX_RETAINED_LOG_LINES
): RunLogChunk[] {
  const total = chunks.reduce((sum, chunk) => sum + chunk.lines.length, 0);
  if (total <= maxLines) return chunks;
  let toDrop = total - maxLines;
  const out: RunLogChunk[] = [];
  for (const chunk of chunks) {
    if (toDrop >= chunk.lines.length) {
      toDrop -= chunk.lines.length;
      continue;
    }
    out.push(
      toDrop > 0
        ? { stream: chunk.stream, lines: chunk.lines.slice(toDrop) }
        : chunk
    );
    toDrop = 0;
  }
  return out;
}

export interface RunStreamSubscriber {
  onChunk: (runId: string, chunk: RunLogChunk) => void;
  onClear: (runId: string) => void;
}

export interface UseRunResult {
  runs: RunRecord[];
  activeRunId: string | null;
  activeRun: RunRecord | null;
  isStarting: boolean;
  error: AppError | null;
  setActiveRunId: (runId: string | null) => void;
  startRun: (request: StartRunRequest) => Promise<string | null>;
  cancelRun: (runId: string) => Promise<void>;
  clearRun: (runId: string) => void;
  closeRun: (runId: string) => void;
  clearError: () => void;
  subscribe: (subscriber: RunStreamSubscriber) => () => void;
  getRunText: (runId: string) => string;
  appendLogRun: (
    label: string,
    text: string,
    result?: { historyStatus?: string; exitCode?: number | null }
  ) => string;
}

function toAppError(err: unknown, fallbackMessage: string): AppError {
  if (isAppError(err)) {
    return err;
  }
  return {
    code: "UNKNOWN",
    message: fallbackMessage,
    raw: err instanceof Error ? err.message : String(err),
    steps: [],
  };
}

export function useRun(): UseRunResult {
  const [runs, setRuns] = useState<RunRecord[]>([]);
  const [activeRunId, setActiveRunId] = useState<string | null>(null);
  const [isStarting, setIsStarting] = useState(false);
  const [error, setError] = useState<AppError | null>(null);

  const runsRef = useRef<RunRecord[]>(runs);
  runsRef.current = runs;

  const subscribersRef = useRef<Set<RunStreamSubscriber>>(new Set());

  const subscribe = useCallback((subscriber: RunStreamSubscriber) => {
    subscribersRef.current.add(subscriber);
    return () => {
      subscribersRef.current.delete(subscriber);
    };
  }, []);

  useEffect(() => {
    let active = true;
    let unlistenLog: (() => void) | undefined;
    let unlistenExit: (() => void) | undefined;

    onRunLog((event) => {
      if (!active) return;
      const chunk: RunLogChunk = { stream: event.stream, lines: event.lines };

      setRuns((prev) =>
        prev.map((run) =>
          run.runId === event.runId
            ? { ...run, chunks: capRunChunks([...run.chunks, chunk]) }
            : run
        )
      );

      for (const subscriber of subscribersRef.current) {
        subscriber.onChunk(event.runId, chunk);
      }
    })
      .then((fn) => {
        if (active) unlistenLog = fn;
        else fn();
      })
      .catch(() => {
        // Ignore outside Tauri runtime (e.g. plain Vite browser preview)
      });

    onRunExit((event) => {
      if (!active) return;
      const existing = runsRef.current.find((r) => r.runId === event.runId);
      const status =
        existing?.status === "cancelled"
          ? "cancelled"
          : event.code === 0
            ? "success"
            : "failed";
      finishQuietly({
        id: event.runId,
        status,
        exitCode: event.code,
        url: null,
        logText: null,
      });
      const now = Date.now();
      setRuns((prev) =>
        prev.map((run) => {
          if (run.runId !== event.runId) return run;
          return {
            ...run,
            status: run.status === "cancelled" ? "cancelled" : "exited",
            exitCode: event.code,
            finishedAt: now,
          };
        })
      );
    })
      .then((fn) => {
        if (active) unlistenExit = fn;
        else fn();
      })
      .catch(() => {
        // Ignore outside Tauri runtime
      });

    return () => {
      active = false;
      unlistenLog?.();
      unlistenExit?.();
    };
  }, []);

  const startRun = useCallback(
    async (request: StartRunRequest): Promise<string | null> => {
      setIsStarting(true);
      setError(null);
      try {
        const res = await ipcStartRun(request);
        const newRun: RunRecord = {
          runId: res.runId,
          label: res.label,
          status: "running",
          exitCode: null,
          startedAt: Date.now(),
          finishedAt: null,
          chunks: [],
        };
        setRuns((prev) => [...prev, newRun]);
        setActiveRunId(res.runId);
        recordStartQuietly({
          id: res.runId,
          projectId:
            request.projectId ??
            (typeof request.kind === "object" && "projectId" in request.kind
              ? request.kind.projectId
              : null),
          kind: request.historyKind ?? "run",
          label: res.label,
        });
        return res.runId;
      } catch (err) {
        setError(toAppError(err, "Could not start the command."));
        return null;
      } finally {
        setIsStarting(false);
      }
    },
    []
  );

  const cancelRun = useCallback(async (runId: string): Promise<void> => {
    setError(null);
    setRuns((prev) =>
      prev.map((run) =>
        run.runId === runId && run.status === "running"
          ? { ...run, status: "cancelled", finishedAt: Date.now() }
          : run
      )
    );
    try {
      await ipcCancelRun(runId);
    } catch (err) {
      setError(toAppError(err, "Could not cancel the running command."));
    }
  }, []);

  const clearRun = useCallback((runId: string) => {
    setRuns((prev) =>
      prev.map((run) => (run.runId === runId ? { ...run, chunks: [] } : run))
    );
    for (const subscriber of subscribersRef.current) {
      subscriber.onClear(runId);
    }
  }, []);

  const closeRun = useCallback((runId: string) => {
    setRuns((prev) => {
      const idx = prev.findIndex((r) => r.runId === runId);
      if (idx === -1) return prev;
      const next = prev.filter((r) => r.runId !== runId);
      setActiveRunId((current) => {
        if (current !== runId) return current;
        if (next.length === 0) return null;
        return next[Math.min(idx, next.length - 1)].runId;
      });
      return next;
    });
  }, []);

  const clearError = useCallback(() => {
    setError(null);
  }, []);

  /** Records output from a direct IPC call (e.g. a failed git push) as a
   * finished run so it appears in the log drawer alongside streamed runs.
   * Callers that know the outcome (e.g. opening a past run from history)
   * must pass its stored `historyStatus`/`exitCode` — the tab colour and
   * Fix-it panel come from those, never from a guessed default. */
  const appendLogRun = useCallback(
    (
      label: string,
      text: string,
      result?: { historyStatus?: string; exitCode?: number | null }
    ): string => {
      const runId =
        typeof globalThis.crypto?.randomUUID === "function"
          ? globalThis.crypto.randomUUID()
          : `local-${Date.now()}-${Math.random().toString(36).slice(2)}`;
      const now = Date.now();
      const record: RunRecord = {
        runId,
        label,
        status: result?.historyStatus === "cancelled" ? "cancelled" : "exited",
        exitCode: result?.exitCode ?? null,
        startedAt: now,
        finishedAt: now,
        chunks: capRunChunks([{ stream: "stderr", lines: text.split("\n") }]),
        historyStatus: result?.historyStatus,
      };
      setRuns((prev) => [...prev, record]);
      setActiveRunId(runId);
      return runId;
    },
    []
  );

  const getRunText = useCallback((runId: string): string => {
    const run = runsRef.current.find((r) => r.runId === runId);
    if (!run) return "";
    return run.chunks.flatMap((chunk) => chunk.lines).join("\n");
  }, []);

  const activeRun =
    activeRunId === null
      ? null
      : (runs.find((r) => r.runId === activeRunId) ?? null);

  return {
    runs,
    activeRunId,
    activeRun,
    isStarting,
    error,
    setActiveRunId,
    startRun,
    cancelRun,
    clearRun,
    closeRun,
    clearError,
    subscribe,
    getRunText,
    appendLogRun,
  };
}
