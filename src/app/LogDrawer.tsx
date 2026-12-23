// SPDX-License-Identifier: AGPL-3.0-only
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import {
  ChevronDown,
  ChevronUp,
  Trash2,
  Copy,
  Check,
  WrapText,
  Square,
  ArrowDownToLine,
  X,
} from "lucide-react";
import {
  getRunTabStatus,
  shouldShowErrorPanel,
  type RunLogChunk,
  type RunRecord,
  type RunStreamSubscriber,
} from "@/hooks/useRun";
import { ErrorPanel } from "@/components/ErrorPanel";
import {
  isOpenableProblem,
  parseSwiftDiagnostics,
  problemLocationLabel,
  type SwiftProblem,
} from "@/lib/swiftDiagnostics";

interface LogDrawerProps {
  open: boolean;
  onToggle: () => void;
  runs: RunRecord[];
  activeRun: RunRecord | null;
  activeRunId: string | null;
  onSelectRun: (runId: string) => void;
  onCloseRun: (runId: string) => void;
  onClearRun: (runId: string) => void;
  onCancelRun: (runId: string) => void;
  getRunText: (runId: string) => string;
  subscribe: (subscriber: RunStreamSubscriber) => () => void;
  onOpenProblem?: (problem: SwiftProblem) => void;
}

const MIN_HEIGHT = 120;
const MAX_HEIGHT = 520;
const DEFAULT_HEIGHT = 240;

function formatChunkForTerminal(chunk: RunLogChunk): string {
  const suffix = "\r\n";
  if (chunk.stream === "stderr") {
    return chunk.lines.map((line) => `\x1b[38;2;239;68;68m${line}\x1b[0m`).join(suffix) + suffix;
  }
  return chunk.lines.join(suffix) + suffix;
}

function statusDotClass(run: RunRecord): string {
  switch (getRunTabStatus(run)) {
    case "running":
      return "bg-[var(--color-amber)] animate-pulse";
    case "success":
      return "bg-[var(--color-ok)]";
    case "cancelled":
      return "bg-[var(--color-muted)]";
    default:
      return "bg-[var(--color-error)]";
  }
}

function statusTitle(run: RunRecord): string {
  switch (getRunTabStatus(run)) {
    case "running":
      return "Running";
    case "success":
      return "Succeeded";
    case "cancelled":
      return "Cancelled";
    default:
      return `Failed (exit code ${run.exitCode ?? "unknown"})`;
  }
}

function formatElapsed(startedAt: number, now: number): string {
  const totalSec = Math.max(0, Math.floor((now - startedAt) / 1000));
  const mins = Math.floor(totalSec / 60)
    .toString()
    .padStart(2, "0");
  const secs = (totalSec % 60).toString().padStart(2, "0");
  return `${mins}:${secs}`;
}

export function LogDrawer({
  open,
  onToggle,
  runs,
  activeRun,
  activeRunId,
  onSelectRun,
  onCloseRun,
  onClearRun,
  onCancelRun,
  getRunText,
  subscribe,
  onOpenProblem,
}: LogDrawerProps) {
  const [height, setHeight] = useState(DEFAULT_HEIGHT);
  const [wrap, setWrap] = useState(true);
  const [autoScroll, setAutoScroll] = useState(true);
  const [copied, setCopied] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  const hostRef = useRef<HTMLDivElement | null>(null);
  const termRef = useRef<Terminal | null>(null);
  const fitRef = useRef<FitAddon | null>(null);

  const activeRunIdRef = useRef<string | null>(activeRunId);
  activeRunIdRef.current = activeRunId;

  const autoScrollRef = useRef<boolean>(autoScroll);
  autoScrollRef.current = autoScroll;

  const wrapRef = useRef<boolean>(wrap);
  wrapRef.current = wrap;

  const draggingRef = useRef<{ startY: number; startHeight: number } | null>(null);

  const fitTerminal = useCallback(() => {
    const term = termRef.current;
    const fit = fitRef.current;
    if (!term || !fit) return;

    try {
      const dims = fit.proposeDimensions();
      if (!dims) return;
      const targetCols = wrapRef.current ? dims.cols : Math.max(dims.cols, 240);
      term.resize(targetCols, dims.rows);
    } catch {
      // Ignore transient zero-size layout states while collapsing
    }
  }, []);

  // Initialize xterm instance when drawer opens
  useEffect(() => {
    if (!open || !hostRef.current) return;

    const term = new Terminal({
      convertEol: false,
      disableStdin: true,
      cursorBlink: false,
      cursorInactiveStyle: "none",
      fontFamily: '"JetBrains Mono", "Cascadia Code", Consolas, ui-monospace, monospace',
      fontSize: 12,
      lineHeight: 1.35,
      scrollback: 10000,
      theme: {
        background: "#0B0D11",
        foreground: "#E7E9EE",
        cursor: "#F59E0B",
        selectionBackground: "rgba(245, 158, 11, 0.28)",
        black: "#151821",
        red: "#EF4444",
        green: "#22C55E",
        yellow: "#EAB308",
        blue: "#38BDF8",
        magenta: "#C084FC",
        cyan: "#22D3EE",
        white: "#E7E9EE",
        brightBlack: "#8A90A0",
        brightRed: "#F87171",
        brightGreen: "#4ADE80",
        brightYellow: "#FACC15",
        brightBlue: "#7DD3FC",
        brightMagenta: "#D8B4FE",
        brightCyan: "#67E8F9",
        brightWhite: "#FFFFFF",
      },
    });

    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(hostRef.current);

    termRef.current = term;
    fitRef.current = fit;

    const scrollSub = term.onScroll(() => {
      const buffer = term.buffer.active;
      const atBottom = buffer.viewportY >= buffer.baseY;
      if (!atBottom && autoScrollRef.current) {
        setAutoScroll(false);
      }
    });

    fitTerminal();

    const resizeObserver = new ResizeObserver(() => {
      fitTerminal();
    });
    resizeObserver.observe(hostRef.current);

    return () => {
      resizeObserver.disconnect();
      scrollSub.dispose();
      term.dispose();
      termRef.current = null;
      fitRef.current = null;
    };
  }, [open, fitTerminal]);

  // Refit whenever wrap mode or height changes
  useEffect(() => {
    if (!open) return;
    fitTerminal();
  }, [open, wrap, height, fitTerminal]);

  // Replay active run logs when switching tabs or opening drawer
  useEffect(() => {
    const term = termRef.current;
    if (!open || !term) return;

    term.reset();
    if (!activeRun) {
      term.writeln(
        "\x1b[38;2;138;144;160mNo runs yet. Click \"Test run\" to stream output here.\x1b[0m"
      );
      return;
    }

    for (const chunk of activeRun.chunks) {
      term.write(formatChunkForTerminal(chunk));
    }
    if (autoScrollRef.current) {
      term.scrollToBottom();
    }
    // Only replay when drawer opens or active tab switches; live chunks stream via subscribe.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, activeRunId]);

  // Stream incoming log chunks directly to xterm without React re-render overhead
  useEffect(() => {
    return subscribe({
      onChunk: (runId, chunk) => {
        if (runId !== activeRunIdRef.current) return;
        const term = termRef.current;
        if (!term) return;
        term.write(formatChunkForTerminal(chunk));
        if (autoScrollRef.current) {
          term.scrollToBottom();
        }
      },
      onClear: (runId) => {
        if (runId !== activeRunIdRef.current) return;
        termRef.current?.clear();
      },
    });
  }, [subscribe]);

  // Drag-resize handlers
  const handleResizePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!open) return;
    event.preventDefault();
    draggingRef.current = { startY: event.clientY, startHeight: height };

    const handleMove = (moveEvent: PointerEvent) => {
      if (!draggingRef.current) return;
      const delta = draggingRef.current.startY - moveEvent.clientY;
      const next = Math.min(
        MAX_HEIGHT,
        Math.max(MIN_HEIGHT, draggingRef.current.startHeight + delta)
      );
      setHeight(next);
    };

    const handleUp = () => {
      draggingRef.current = null;
      window.removeEventListener("pointermove", handleMove);
      window.removeEventListener("pointerup", handleUp);
    };

    window.addEventListener("pointermove", handleMove);
    window.addEventListener("pointerup", handleUp);
  };

  const handleCopy = async () => {
    if (!activeRunId) return;
    const text = getRunText(activeRunId);
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard API may be unavailable in restricted contexts
    }
  };

  const handleToggleAutoScroll = () => {
    setAutoScroll((prev) => {
      const next = !prev;
      if (next) {
        termRef.current?.scrollToBottom();
      }
      return next;
    });
  };

  const isActiveRunning = activeRun?.status === "running";

  // Swift compiler diagnostics from the active run's log -> Problems list.
  const problems = useMemo(
    () => (activeRun ? parseSwiftDiagnostics(getRunText(activeRun.runId)) : []),
    [activeRun, getRunText]
  );

  useEffect(() => {
    if (!isActiveRunning) return;
    setNow(Date.now());
    const timer = window.setInterval(() => {
      setNow(Date.now());
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isActiveRunning, activeRunId]);

  return (
    <section
      aria-label="Log drawer"
      style={{ height: open ? `${height}px` : "32px" }}
      className="relative flex shrink-0 flex-col border-t border-[var(--color-border)] bg-[var(--color-bg)]"
    >
      {/* Top drag-resize handle */}
      {open && (
        <div
          role="separator"
          aria-orientation="horizontal"
          aria-label="Resize log drawer"
          onPointerDown={handleResizePointerDown}
          className="absolute -top-1 left-0 right-0 z-10 h-2 cursor-row-resize transition-colors duration-150 hover:bg-[var(--color-amber)]/35"
        />
      )}

      {/* Header bar with toggle, run tabs, and toolbar */}
      <div className="flex h-8 shrink-0 items-center justify-between gap-2 px-3">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <button
            type="button"
            onClick={onToggle}
            aria-expanded={open}
            aria-label={open ? "Collapse log drawer" : "Expand log drawer"}
            className="flex shrink-0 items-center gap-1.5 text-xs font-medium text-[var(--color-muted)] transition-colors duration-150 ease-out hover:text-[var(--color-text)]"
          >
            {open ? (
              <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span>Logs</span>
            <span className="font-mono text-[10px] text-[var(--color-muted)]">Ctrl+`</span>
          </button>

          {/* Run tabs */}
          <div
            role="tablist"
            aria-label="Run output tabs"
            className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto"
          >
            {runs.map((run) => {
              const selected = run.runId === activeRunId;
              return (
                <div
                  key={run.runId}
                  role="tab"
                  aria-selected={selected}
                  className={`flex h-6 shrink-0 items-center gap-1.5 rounded-md border px-2 text-[11px] transition-colors duration-150 ease-out ${
                    selected
                      ? "border-[var(--color-amber)]/40 bg-[var(--color-amber)]/10 text-[var(--color-text)]"
                      : "border-transparent bg-[var(--color-surface)] text-[var(--color-muted)] hover:bg-[var(--color-surface-hover)] hover:text-[var(--color-text)]"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onSelectRun(run.runId)}
                    className="flex items-center gap-1.5"
                    title={`${run.label} — ${statusTitle(run)}`}
                  >
                    <span
                      className={`h-1.5 w-1.5 shrink-0 rounded-full ${statusDotClass(run)}`}
                    />
                    <span className="max-w-36 truncate font-mono">{run.label}</span>
                    {run.status === "running" && run.runId === activeRunId && (
                      <span className="font-mono text-[10px] text-[var(--color-amber)]">
                        still running ({formatElapsed(run.startedAt, now)})
                      </span>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => onCloseRun(run.runId)}
                    aria-label={`Close tab ${run.label}`}
                    className="rounded p-0.5 text-[var(--color-muted)] hover:bg-white/10 hover:text-[var(--color-text)]"
                  >
                    <X className="h-2.5 w-2.5" aria-hidden="true" />
                  </button>
                </div>
              );
            })}
          </div>
        </div>

        {/* Toolbar */}
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            disabled={!activeRun}
            onClick={() => activeRunId && onClearRun(activeRunId)}
            aria-label="Clear logs"
            title="Clear"
            className="flex h-6 w-6 items-center justify-center rounded text-[var(--color-muted)] transition-colors duration-150 hover:bg-[var(--color-surface-hover)] hover:text-[var(--color-text)] disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-[var(--color-muted)]"
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
          </button>

          <button
            type="button"
            disabled={!activeRun}
            onClick={() => void handleCopy()}
            aria-label="Copy logs"
            title={copied ? "Copied" : "Copy"}
            className="flex h-6 w-6 items-center justify-center rounded text-[var(--color-muted)] transition-colors duration-150 hover:bg-[var(--color-surface-hover)] hover:text-[var(--color-text)] disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-[var(--color-muted)]"
          >
            {copied ? (
              <Check className="h-3.5 w-3.5 text-[var(--color-ok)]" aria-hidden="true" />
            ) : (
              <Copy className="h-3.5 w-3.5" aria-hidden="true" />
            )}
          </button>

          <button
            type="button"
            onClick={() => setWrap((prev) => !prev)}
            aria-label="Toggle word wrap"
            aria-pressed={wrap}
            title={wrap ? "Wrap: On" : "Wrap: Off"}
            className={`flex h-6 w-6 items-center justify-center rounded transition-colors duration-150 ${
              wrap
                ? "bg-[var(--color-amber)]/15 text-[var(--color-amber)]"
                : "text-[var(--color-muted)] hover:bg-[var(--color-surface-hover)] hover:text-[var(--color-text)]"
            }`}
          >
            <WrapText className="h-3.5 w-3.5" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={handleToggleAutoScroll}
            aria-label="Toggle auto-scroll lock"
            aria-pressed={autoScroll}
            title={autoScroll ? "Auto-scroll: Locked" : "Auto-scroll: Paused"}
            className={`flex h-6 w-6 items-center justify-center rounded transition-colors duration-150 ${
              autoScroll
                ? "bg-[var(--color-amber)]/15 text-[var(--color-amber)]"
                : "text-[var(--color-muted)] hover:bg-[var(--color-surface-hover)] hover:text-[var(--color-text)]"
            }`}
          >
            <ArrowDownToLine className="h-3.5 w-3.5" aria-hidden="true" />
          </button>

          <button
            type="button"
            disabled={!isActiveRunning}
            onClick={() => activeRunId && onCancelRun(activeRunId)}
            aria-label="Cancel active run"
            title="Cancel"
            className="flex h-6 w-6 items-center justify-center rounded text-[var(--color-muted)] transition-colors duration-150 hover:bg-[var(--color-error)]/20 hover:text-[var(--color-error)] disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-[var(--color-muted)]"
          >
            <Square className="h-3 w-3" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Failed run -> Error Translator "Fix it" panel (raw logs stay in xterm below) */}
      {open &&
        activeRun &&
        shouldShowErrorPanel(activeRun, getRunText(activeRun.runId)) && (
          <div className="max-h-44 shrink-0 overflow-y-auto border-t border-[var(--color-border)] px-3 py-2">
            <ErrorPanel
              error={{
                code: "RUN_FAILED",
                message: `${activeRun.label} failed (exit code ${activeRun.exitCode ?? "unknown"}).`,
                raw: getRunText(activeRun.runId) || null,
                steps: [],
              }}
            />
          </div>
        )}

      {/* xterm container */}
      {open && (
        <div
          ref={hostRef}
          className={`wswift-xterm-host min-h-0 flex-1 overflow-hidden border-t border-[var(--color-border)] bg-[var(--color-bg)] ${
            wrap ? "" : "wswift-xterm-nowrap"
          }`}
        />
      )}

      {/* Problems list below the log (Swift diagnostics, clickable) */}
      {open && problems.length > 0 && (
        <div className="max-h-28 shrink-0 overflow-y-auto border-t border-[var(--color-border)] px-3 py-1.5">
          <p className="text-[10px] font-semibold tracking-wide text-[var(--color-muted)] uppercase">
            Problems ({problems.length})
          </p>
          <ul className="mt-1 flex flex-col gap-0.5">
            {problems.map((problem, idx) => {
              const openable = isOpenableProblem(problem) && onOpenProblem !== undefined;
              return (
                <li key={`${problem.file}-${problem.line}-${idx}`}>
                  <button
                    type="button"
                    disabled={!openable}
                    onClick={() => onOpenProblem?.(problem)}
                    title={openable ? "Open in the Quick editor" : problem.file}
                    className={`flex w-full items-center gap-2 rounded px-1.5 py-0.5 text-left text-[11px] ${
                      openable
                        ? "hover:bg-[var(--color-surface-hover)]"
                        : "cursor-default opacity-70"
                    }`}
                  >
                    <span
                      className={`shrink-0 font-mono ${
                        problem.severity === "error"
                          ? "text-[var(--color-error)]"
                          : "text-[var(--color-warn)]"
                      }`}
                    >
                      {problemLocationLabel(problem)}
                    </span>
                    <span className="truncate text-[var(--color-text)]">{problem.message}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </section>
  );
}
