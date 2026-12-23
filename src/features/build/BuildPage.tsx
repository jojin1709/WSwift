// SPDX-License-Identifier: AGPL-3.0-only
import { useMemo, useState } from "react";
import {
  AlertCircle,
  Camera,
  CheckCircle2,
  ExternalLink,
  Hammer,
  History,
  Loader2,
  RefreshCw,
  Terminal,
} from "lucide-react";
import type { Project, RunHistoryEntry } from "@/lib/tauri";

interface BuildPageProps {
  entries: RunHistoryEntry[];
  projects: Project[];
  onOpenLogs: (entry: RunHistoryEntry) => void;
  onOpenUrl: (url: string) => void;
  onRefresh: () => void;
  onBuildLocalIos: () => void;
  localBuildEnabled: boolean;
  localBuildReason: string | null;
  onPreviewCloud: () => void;
  previewEnabled: boolean;
  previewReason: string | null;
  previewBuilding: boolean;
}

function formatDuration(secs: number | null): string {
  if (secs === null) return "—";
  if (secs < 60) return `${secs}s`;
  const mins = Math.floor(secs / 60);
  const rem = secs % 60;
  return rem > 0 ? `${mins}m ${rem}s` : `${mins}m`;
}

function statusBadge(entry: RunHistoryEntry): { label: string; className: string } {
  switch (entry.status) {
    case "success":
      return {
        label: "Success",
        className: "border-[var(--color-ok)]/40 bg-[var(--color-ok)]/10 text-[var(--color-ok)]",
      };
    case "failed":
      return {
        label: entry.exitCode !== null ? `Failed (exit ${entry.exitCode})` : "Failed",
        className:
          "border-[var(--color-error)]/40 bg-[var(--color-error)]/10 text-[var(--color-error)]",
      };
    case "cancelled":
      return {
        label: "Cancelled",
        className:
          "border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-muted)]",
      };
    case "running":
      return {
        label: "Running",
        className:
          "border-[var(--color-amber)]/40 bg-[var(--color-amber)]/10 text-[var(--color-amber)]",
      };
    default:
      return {
        label: entry.status,
        className:
          "border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-muted)]",
      };
  }
}

function kindLabel(kind: string): string {
  switch (kind) {
    case "cloud":
      return "Cloud Mac";
    case "build":
      return "Local iOS build";
    case "wizard":
      return "Setup wizard";
    default:
      return "Command";
  }
}

/**
 * Build page: persistent run history (cloud builds + wizard/command runs
 * from SQLite) with kind/status/project/search filters and an
 * "Open logs" action per row.
 */
export function BuildPage({
  entries,
  projects,
  onOpenLogs,
  onOpenUrl,
  onRefresh,
  onBuildLocalIos,
  localBuildEnabled,
  localBuildReason,
  onPreviewCloud,
  previewEnabled,
  previewReason,
  previewBuilding,
}: BuildPageProps) {
  const [kindFilter, setKindFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [projectFilter, setProjectFilter] = useState("all");
  const [search, setSearch] = useState("");

  const projectNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of projects) map.set(p.id, p.name);
    return map;
  }, [projects]);

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    return entries.filter((entry) => {
      if (kindFilter !== "all" && entry.kind !== kindFilter) return false;
      if (statusFilter !== "all" && entry.status !== statusFilter) return false;
      if (projectFilter !== "all" && entry.projectId !== projectFilter) return false;
      if (q.length > 0 && !entry.label.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [entries, kindFilter, statusFilter, projectFilter, search]);

  const selectClass =
    "rounded-[var(--radius-button)] border border-[var(--color-border)] bg-[var(--color-surface)] px-2 py-1.5 text-xs text-[var(--color-text)]";

  return (
    <div className="flex flex-col gap-5">
      <div className="glass-card flex flex-wrap items-center justify-between gap-3 p-5">
        <div className="flex items-center gap-2.5">
          <History className="h-5 w-5 text-[var(--color-amber)]" aria-hidden="true" />
          <div>
            <h1 className="text-base font-semibold text-[var(--color-text)]">Build History</h1>
            <p className="text-xs text-[var(--color-muted)]">
              Every Cloud Mac build and wizard/command run, saved locally with its duration.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={!localBuildEnabled}
            onClick={onBuildLocalIos}
            title={localBuildEnabled ? "xtool dev build --ipa inside WSL" : (localBuildReason ?? undefined)}
            className="inline-flex items-center gap-1.5 rounded-[var(--radius-button)] border border-[var(--color-amber)]/50 bg-[var(--color-amber)]/12 px-3 py-1.5 text-xs font-semibold text-[var(--color-amber)] hover:bg-[var(--color-amber)]/20 disabled:opacity-40"
          >
            <Hammer className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Build iOS app locally</span>
          </button>
          <button
            type="button"
            disabled={!previewEnabled || previewBuilding}
            onClick={onPreviewCloud}
            title={
              previewEnabled
                ? "Simulator screenshots + video on a macOS runner (private repos: 10x macOS minutes)"
                : (previewReason ?? undefined)
            }
            className="inline-flex items-center gap-1.5 rounded-[var(--radius-button)] border border-[var(--color-info)]/50 bg-[var(--color-info)]/10 px-3 py-1.5 text-xs font-semibold text-[var(--color-info)] hover:bg-[var(--color-info)]/20 disabled:opacity-40"
          >
            {previewBuilding ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <Camera className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span>{previewBuilding ? "Previewing..." : "Preview in cloud"}</span>
          </button>
          <button
            type="button"
            onClick={onRefresh}
            className="inline-flex items-center gap-1.5 rounded-[var(--radius-button)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-1.5 text-xs font-medium text-[var(--color-text)] hover:bg-[var(--color-surface-hover)]"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      <div className="glass-card flex flex-wrap items-center gap-2 p-4">
        <select
          value={kindFilter}
          onChange={(e) => setKindFilter(e.target.value)}
          aria-label="Filter by type"
          className={selectClass}
        >
          <option value="all">All types</option>
          <option value="cloud">Cloud Mac</option>
          <option value="wizard">Setup wizard</option>
          <option value="run">Commands</option>
        </select>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          aria-label="Filter by status"
          className={selectClass}
        >
          <option value="all">All statuses</option>
          <option value="success">Success</option>
          <option value="failed">Failed</option>
          <option value="cancelled">Cancelled</option>
          <option value="running">Running</option>
        </select>
        <select
          value={projectFilter}
          onChange={(e) => setProjectFilter(e.target.value)}
          aria-label="Filter by project"
          className={selectClass}
        >
          <option value="all">All projects</option>
          {projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search labels…"
          aria-label="Search run labels"
          className="min-w-40 flex-1 rounded-[var(--radius-button)] border border-[var(--color-border)] bg-[var(--color-bg)] px-3 py-1.5 text-xs text-[var(--color-text)] placeholder:text-[var(--color-muted)]/60"
        />
        <span className="text-[11px] text-[var(--color-muted)]">
          {visible.length} of {entries.length} runs
        </span>
      </div>

      {visible.length === 0 ? (
        <div className="glass-card flex flex-col items-center justify-center gap-2 p-10 text-center">
          <Terminal className="h-8 w-8 text-[var(--color-muted)]" aria-hidden="true" />
          <p className="text-sm font-medium text-[var(--color-text)]">No runs yet</p>
          <p className="max-w-sm text-xs text-[var(--color-muted)]">
            {entries.length === 0
              ? "Runs you start — Cloud Mac builds, Setup Wizard steps, dashboard commands — will be saved here automatically."
              : "No runs match these filters. Try clearing the search or choosing a different type/status."}
          </p>
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          {visible.map((entry) => {
            const badge = statusBadge(entry);
            const projectName = entry.projectId
              ? (projectNameById.get(entry.projectId) ?? "Project")
              : null;
            return (
              <article
                key={entry.id}
                className="glass-card flex flex-wrap items-center justify-between gap-3 px-4 py-3"
              >
                <div className="flex min-w-0 items-center gap-3">
                  {entry.status === "running" ? (
                    <Loader2
                      className="h-4 w-4 shrink-0 animate-spin text-[var(--color-amber)]"
                      aria-hidden="true"
                    />
                  ) : entry.status === "success" ? (
                    <CheckCircle2
                      className="h-4 w-4 shrink-0 text-[var(--color-ok)]"
                      aria-hidden="true"
                    />
                  ) : entry.status === "failed" ? (
                    <AlertCircle
                      className="h-4 w-4 shrink-0 text-[var(--color-error)]"
                      aria-hidden="true"
                    />
                  ) : (
                    <History
                      className="h-4 w-4 shrink-0 text-[var(--color-muted)]"
                      aria-hidden="true"
                    />
                  )}
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-[var(--color-text)]">
                      {entry.label || kindLabel(entry.kind)}
                    </p>
                    <p className="text-[11px] text-[var(--color-muted)]">
                      {kindLabel(entry.kind)}
                      {projectName ? ` · ${projectName}` : ""} ·{" "}
                      {new Date(entry.startedAt * 1000).toLocaleString()} ·{" "}
                      {formatDuration(entry.durationSecs)}
                    </p>
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  <span
                    className={`rounded border px-2 py-0.5 font-mono text-[10px] ${badge.className}`}
                  >
                    {badge.label}
                  </span>
                  {entry.url && (
                    <button
                      type="button"
                      onClick={() => onOpenUrl(entry.url ?? "")}
                      className="inline-flex items-center gap-1 rounded-[var(--radius-button)] border border-[var(--color-border)] bg-[var(--color-surface)] px-2.5 py-1 text-[11px] font-medium text-[var(--color-text)] hover:bg-[var(--color-surface-hover)]"
                    >
                      <ExternalLink className="h-3 w-3" aria-hidden="true" />
                      <span>GitHub</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onOpenLogs(entry)}
                    className="inline-flex items-center gap-1 rounded-[var(--radius-button)] border border-[var(--color-border)] bg-[var(--color-surface)] px-2.5 py-1 text-[11px] font-medium text-[var(--color-text)] hover:bg-[var(--color-surface-hover)]"
                  >
                    <Terminal className="h-3 w-3" aria-hidden="true" />
                    <span>Open logs</span>
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
