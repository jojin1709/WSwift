// SPDX-License-Identifier: AGPL-3.0-only
import { useState } from "react";
import {
  RefreshCw,
  Wand2,
  ExternalLink,
  Terminal,
  ShieldAlert,
  Play,
  Loader2,
  X,
  FolderOpen,
  Code2,
  Activity,
  Cloud,
  Smartphone,
  Camera,
  Hammer,
} from "lucide-react";
import type {
  DoctorCheckResult,
  DoctorFixAction,
  DoctorStatus,
  Project,
  ProjectFileEvent,
  RunKind,
  StartRunRequest,
} from "@/lib/tauri";

interface DoctorDashboardProps {
  checks: DoctorCheckResult[];
  targetDistro: string | null;
  loadingIds: Set<string>;
  isCheckingAll: boolean;
  isStartingRun: boolean;
  errorMessage: string | null;
  projects: Project[];
  activeProject: Project | null;
  recentActivity: ProjectFileEvent[];
  onSelectProject: (id: string) => void;
  onOpenVsCode: (id: string) => void;
  onOpenFolder: (id: string) => void;
  onOpenEditor: () => void;
  onOpenCloudBuild: () => void;
  onBuildLocalIos: () => void;
  localBuildEnabled: boolean;
  localBuildReason: string | null;
  onRunWindows: () => void;
  onBuildWindows: () => void;
  windowsSwiftEnabled: boolean;
  windowsSwiftReason: string | null;
  onPreviewCloud: () => void;
  previewEnabled: boolean;
  previewReason: string | null;
  previewBuilding: boolean;
  onRecheckAll: () => void;
  onRecheckOne: (id: string) => void;
  onOpenWizard: (initialStep?: number) => void;
  onRunCommand: (request: StartRunRequest) => Promise<void>;
  onOpenUrl: (url: string) => Promise<void>;
  onSelectXip: () => Promise<void>;
  onTestRun: () => void;
  onClearError: () => void;
}

interface AdminPrompt {
  title: string;
  reason: string;
  command: RunKind;
}

const OPTIONAL_CHECK_IDS = new Set(["swift_windows", "github_token"]);

function statusDotClass(status: DoctorStatus): string {
  switch (status) {
    case "ok":
      return "bg-[var(--color-ok)]";
    case "warn":
      return "bg-[var(--color-warn)]";
    case "error":
      return "bg-[var(--color-error)]";
    case "missing":
      return "bg-[var(--color-muted)]";
  }
}

function statusLabel(status: DoctorStatus, isOptional: boolean): string {
  if (isOptional && status !== "ok") {
    return "Optional";
  }
  switch (status) {
    case "ok":
      return "Ready";
    case "warn":
      return "Needs attention";
    case "error":
      return "Check error";
    case "missing":
      return "Missing";
  }
}

function fixButtonLabel(action: DoctorFixAction): string {
  switch (action.type) {
    case "openInstallGuide":
      return action.label;
    case "runWslInstall":
      return "Install Ubuntu";
    case "runWslUpdate":
      return "Update WSL";
    case "runWslSwiftInstall":
      return "Install Swift 6.4";
    case "runUsbmuxdInstall":
      return "Install usbmuxd";
    case "runXtoolInstall":
      return "Install xtool";
    case "openXcodeDownload":
      return "Get Xcode.xip";
    case "selectXcodeXip":
      return "Select .xip";
    case "bindUsbip":
      return "Attach iPhone";
    case "configureGithubToken":
      return "Add token";
  }
}

export function DoctorDashboard({
  checks,
  targetDistro,
  loadingIds,
  isCheckingAll,
  isStartingRun,
  errorMessage,
  projects,
  activeProject,
  recentActivity,
  onSelectProject,
  onOpenVsCode,
  onOpenFolder,
  onOpenEditor,
  onOpenCloudBuild,
  onBuildLocalIos,
  localBuildEnabled,
  localBuildReason,
  onRunWindows,
  onBuildWindows,
  windowsSwiftEnabled,
  windowsSwiftReason,
  onPreviewCloud,
  previewEnabled,
  previewReason,
  previewBuilding,
  onRecheckAll,
  onRecheckOne,
  onOpenWizard,
  onRunCommand,
  onOpenUrl,
  onSelectXip,
  onTestRun,
  onClearError,
}: DoctorDashboardProps) {
  const [adminPrompt, setAdminPrompt] = useState<AdminPrompt | null>(null);

  const requiredChecks = checks.filter((c) => !OPTIONAL_CHECK_IDS.has(c.id));
  const readyCount = requiredChecks.filter((c) => c.status === "ok").length;
  const totalCount = requiredChecks.length;
  const progressPct = totalCount === 0 ? 0 : Math.round((readyCount / totalCount) * 100);

  const handleFixAction = (action: DoctorFixAction) => {
    switch (action.type) {
      case "openInstallGuide":
        if (action.url.includes("usbipd-win")) {
          setAdminPrompt({
            title: "Install usbipd-win via winget",
            reason:
              "Windows asks for administrator permission (UAC) because usbipd-win installs a kernel driver to share USB devices like your iPhone with WSL2.",
            command: "WingetInstallUsbipd",
          });
          return;
        }
        void onOpenUrl(action.url);
        return;
      case "openXcodeDownload":
        void onOpenUrl("https://xcodereleases.com/");
        return;
      case "runWslInstall":
        setAdminPrompt({
          title: "Install Ubuntu 24.04 for WSL2",
          reason:
            "Windows asks for administrator permission (UAC) because installing WSL2 / Ubuntu enables Linux virtualization components.",
          command: "WslInstallUbuntu",
        });
        return;
      case "runWslUpdate":
        setAdminPrompt({
          title: "Update WSL2 kernel",
          reason:
            "Updating the WSL2 kernel enables USBIPD passthrough for iPhone connections and may request administrator permission (UAC).",
          command: "WslUpdate",
        });
        return;
      case "runWslSwiftInstall":
        onOpenWizard(targetDistro ? 1 : 0);
        return;
      case "runUsbmuxdInstall":
        if (!targetDistro) {
          onOpenWizard(0);
          return;
        }
        void onRunCommand({ kind: "WslInstallUsbmuxd" });
        return;
      case "runXtoolInstall":
        onOpenWizard(targetDistro ? 3 : 0);
        return;
      case "selectXcodeXip":
        if (!targetDistro) {
          onOpenWizard(0);
          return;
        }
        void onSelectXip();
        return;
      case "bindUsbip":
        onOpenWizard(2);
        return;
      case "configureGithubToken":
        onOpenWizard(0);
        return;
    }
  };

  return (
    <div className="flex flex-col gap-5">
      {/* Hero Strip: Project Selector & Quick Buttons */}
      <div className="glass-card flex flex-wrap items-center justify-between gap-3 p-4">
        <div className="flex min-w-0 items-center gap-3">
          <label
            htmlFor="active-project-select"
            className="text-xs font-medium text-[var(--color-muted)]"
          >
            Project
          </label>
          <select
            id="active-project-select"
            value={activeProject?.id ?? ""}
            onChange={(e) => e.target.value && onSelectProject(e.target.value)}
            className="max-w-xs rounded-[var(--radius-button)] border border-[var(--color-border)] bg-[var(--color-bg)] px-3 py-1.5 text-xs text-[var(--color-text)]"
          >
            {projects.length === 0 ? (
              <option value="">No projects yet</option>
            ) : (
              projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.kind})
                </option>
              ))
            )}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={!activeProject}
            onClick={() => activeProject && onOpenVsCode(activeProject.id)}
            className="inline-flex items-center gap-1.5 rounded-[var(--radius-button)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-1.5 text-xs font-medium text-[var(--color-text)] hover:bg-[var(--color-surface-hover)] disabled:opacity-40"
          >
            <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Open in VS Code</span>
          </button>
          <button
            type="button"
            disabled={!activeProject}
            onClick={() => activeProject && onOpenFolder(activeProject.id)}
            className="inline-flex items-center gap-1.5 rounded-[var(--radius-button)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-1.5 text-xs font-medium text-[var(--color-text)] hover:bg-[var(--color-surface-hover)] disabled:opacity-40"
          >
            <FolderOpen className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Open folder</span>
          </button>
          <button
            type="button"
            disabled={!activeProject}
            onClick={onOpenEditor}
            className="inline-flex items-center gap-1.5 rounded-[var(--radius-button)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-1.5 text-xs font-medium text-[var(--color-text)] hover:bg-[var(--color-surface-hover)] disabled:opacity-40"
          >
            <Code2 className="h-3.5 w-3.5 text-[var(--color-amber)]" aria-hidden="true" />
            <span>Quick editor</span>
          </button>
          {windowsSwiftEnabled ? (
            <>
              <button
                type="button"
                disabled={!activeProject}
                onClick={onBuildWindows}
                title="swift build in the project folder (plain Swift packages / Win32 only)"
                className="inline-flex items-center gap-1.5 rounded-[var(--radius-button)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-1.5 text-xs font-medium text-[var(--color-text)] hover:bg-[var(--color-surface-hover)] disabled:opacity-40"
              >
                <Hammer className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Build on Windows</span>
              </button>
              <button
                type="button"
                disabled={!activeProject}
                onClick={onRunWindows}
                title="swift run in the project folder (plain Swift packages / Win32 only)"
                className="inline-flex items-center gap-1.5 rounded-[var(--radius-button)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-1.5 text-xs font-medium text-[var(--color-text)] hover:bg-[var(--color-surface-hover)] disabled:opacity-40"
              >
                <Play className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Run on Windows</span>
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => void onOpenUrl("https://www.swift.org/install/windows/")}
              title={windowsSwiftReason ?? undefined}
              className="inline-flex items-center gap-1.5 rounded-[var(--radius-button)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-1.5 text-xs font-medium text-[var(--color-muted)] hover:bg-[var(--color-surface-hover)] hover:text-[var(--color-text)]"
            >
              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Install Swift for Windows</span>
            </button>
          )}
          <button
            type="button"
            disabled={!localBuildEnabled}
            onClick={onBuildLocalIos}
            title={localBuildEnabled ? "xtool dev build --ipa inside WSL" : (localBuildReason ?? undefined)}
            className="inline-flex items-center gap-1.5 rounded-[var(--radius-button)] border border-[var(--color-amber)]/50 bg-[var(--color-amber)]/12 px-3 py-1.5 text-xs font-semibold text-[var(--color-amber)] hover:bg-[var(--color-amber)]/20 disabled:opacity-40"
          >
            <Smartphone className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Build iOS app locally</span>
          </button>
          <button
            type="button"
            disabled={!activeProject}
            onClick={onOpenCloudBuild}
            className="amber-glow inline-flex items-center gap-1.5 rounded-[var(--radius-button)] bg-[var(--color-amber)] px-3 py-1.5 text-xs font-semibold text-[#0B0D11] hover:bg-[var(--color-orange)] disabled:opacity-40"
          >
            <Cloud className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Build on Cloud Mac</span>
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
        </div>

        {!localBuildEnabled && localBuildReason && (
          <p className="w-full text-right text-[11px] text-[var(--color-warn)]">
            Local iOS build disabled: {localBuildReason}
          </p>
        )}
      </div>

      {/* Header & Health Bar */}
      <div className="glass-card flex flex-col gap-4 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-base font-semibold tracking-tight text-[var(--color-text)]">
              Environment Doctor
            </h1>
            <p className="mt-0.5 text-xs text-[var(--color-muted)]">
              Checks local Windows, WSL2
              {targetDistro ? ` (${targetDistro})` : ""}, iPhone passthrough, and Cloud Mac prerequisites in parallel.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {import.meta.env.DEV && (
              <button
                type="button"
                disabled={isStartingRun}
                onClick={onTestRun}
                className="inline-flex items-center gap-1.5 rounded-[var(--radius-button)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-1.5 text-xs font-medium text-[var(--color-muted)] transition-colors duration-150 hover:bg-[var(--color-surface-hover)] hover:text-[var(--color-text)] disabled:opacity-50"
                title="Dev-only diagnostic ping"
              >
                <Play className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Dev: Test run</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => onOpenWizard(0)}
              className="inline-flex items-center gap-1.5 rounded-[var(--radius-button)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-1.5 text-xs font-medium text-[var(--color-text)] transition-colors duration-150 hover:bg-[var(--color-surface-hover)]"
            >
              <Wand2 className="h-3.5 w-3.5 text-[var(--color-amber)]" aria-hidden="true" />
              <span>Setup Wizard</span>
            </button>

            <button
              type="button"
              disabled={isCheckingAll}
              onClick={onRecheckAll}
              className="amber-glow inline-flex items-center gap-1.5 rounded-[var(--radius-button)] bg-[var(--color-amber)] px-3.5 py-1.5 text-xs font-semibold text-[#0B0D11] transition-colors duration-150 hover:bg-[var(--color-orange)] disabled:opacity-60"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${isCheckingAll ? "animate-spin" : ""}`}
                aria-hidden="true"
              />
              <span>{isCheckingAll ? "Checking..." : "Re-check all"}</span>
            </button>
          </div>
        </div>

        {/* Progress Bar */}
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium text-[var(--color-text)]">
              {totalCount === 0
                ? "Running initial checks..."
                : `${readyCount}/${totalCount} ready`}
              {totalCount > 0 && (
                <span className="ml-2 font-normal text-[var(--color-muted)]">
                  (required checks; Swift Windows &amp; GitHub Token are optional)
                </span>
              )}
            </span>
            <span className="font-mono text-[11px] text-[var(--color-muted)]">
              {progressPct}%
            </span>
          </div>
          <div className="h-2 w-full overflow-hidden rounded-full bg-white/5">
            <div
              className={`h-full rounded-full transition-all duration-300 ease-out ${
                progressPct === 100 ? "bg-[var(--color-ok)]" : "bg-[var(--color-amber)]"
              }`}
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </div>

        {errorMessage && (
          <div
            role="alert"
            className="flex items-start justify-between gap-2 rounded-[var(--radius-button)] border border-[var(--color-error)]/40 bg-[var(--color-error)]/10 px-3 py-2 text-xs text-[var(--color-text)]"
          >
            <span className="text-[var(--color-error)]">{errorMessage}</span>
            <button
              type="button"
              onClick={onClearError}
              aria-label="Dismiss error"
              className="rounded p-0.5 text-[var(--color-muted)] hover:bg-white/10 hover:text-[var(--color-text)]"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        )}
      </div>

      {/* Cards Grid */}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
        {checks.map((check) => {
          const isLoading = loadingIds.has(check.id);
          const isOptional = OPTIONAL_CHECK_IDS.has(check.id);
          return (
            <article
              key={check.id}
              className="glass-card flex flex-col justify-between gap-3 p-4"
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    {isLoading ? (
                      <Loader2
                        className="h-3.5 w-3.5 shrink-0 animate-spin text-[var(--color-amber)]"
                        aria-hidden="true"
                      />
                    ) : (
                      <span
                        className={`h-2.5 w-2.5 shrink-0 rounded-full ${statusDotClass(check.status)}`}
                        title={statusLabel(check.status, isOptional)}
                      />
                    )}
                    <h2 className="truncate text-xs font-semibold text-[var(--color-text)]">
                      {check.title}
                    </h2>
                  </div>

                  <button
                    type="button"
                    disabled={isLoading}
                    onClick={() => onRecheckOne(check.id)}
                    aria-label={`Re-check ${check.title}`}
                    title="Re-check"
                    className="rounded p-1 text-[var(--color-muted)] transition-colors duration-150 hover:bg-[var(--color-surface-hover)] hover:text-[var(--color-text)] disabled:opacity-40"
                  >
                    <RefreshCw
                      className={`h-3 w-3 ${isLoading ? "animate-spin" : ""}`}
                      aria-hidden="true"
                    />
                  </button>
                </div>

                <p className="mt-2 line-clamp-2 text-xs leading-relaxed text-[var(--color-muted)]">
                  {isLoading ? "Checking..." : check.detail}
                </p>
              </div>

              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-medium text-[var(--color-muted)]">
                  {statusLabel(check.status, isOptional)}
                </span>

                {check.fixAction && (
                  <div className="flex items-center gap-1.5">
                    {check.fixAction.type === "selectXcodeXip" && (
                      <button
                        type="button"
                        onClick={() => void onOpenUrl("https://xcodereleases.com/")}
                        className="inline-flex items-center gap-1 rounded-[var(--radius-button)] border border-[var(--color-border)] bg-[var(--color-surface)] px-2.5 py-1 text-[11px] font-medium text-[var(--color-text)] transition-colors duration-150 hover:border-[var(--color-amber)]/40 hover:bg-[var(--color-amber)]/10 hover:text-[var(--color-amber)]"
                      >
                        <ExternalLink className="h-3 w-3" aria-hidden="true" />
                        <span>Download</span>
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={isLoading || isStartingRun}
                      onClick={() => check.fixAction && handleFixAction(check.fixAction)}
                      className="inline-flex items-center gap-1.5 rounded-[var(--radius-button)] border border-[var(--color-border)] bg-[var(--color-surface)] px-2.5 py-1 text-[11px] font-medium text-[var(--color-text)] transition-colors duration-150 hover:border-[var(--color-amber)]/40 hover:bg-[var(--color-amber)]/10 hover:text-[var(--color-amber)] disabled:opacity-50"
                    >
                      {check.fixAction.type === "openInstallGuide" &&
                      !check.fixAction.url.includes("usbipd-win") ? (
                        <ExternalLink className="h-3 w-3" aria-hidden="true" />
                      ) : check.fixAction.type === "openXcodeDownload" ? (
                        <ExternalLink className="h-3 w-3" aria-hidden="true" />
                      ) : (
                        <Terminal className="h-3 w-3" aria-hidden="true" />
                      )}
                      <span>{fixButtonLabel(check.fixAction)}</span>
                    </button>
                  </div>
                )}
              </div>
            </article>
          );
        })}
      </div>

      {/* Recent Activity Feed */}
      <section className="glass-card p-4">
        <div className="flex items-center gap-2 text-xs font-semibold text-[var(--color-text)]">
          <Activity className="h-3.5 w-3.5 text-[var(--color-amber)]" aria-hidden="true" />
          <span>Recent activity</span>
        </div>
        {recentActivity.length === 0 ? (
          <p className="mt-2 text-xs text-[var(--color-muted)]">
            {activeProject
              ? `Watching ${activeProject.name} — save a file to see updates here.`
              : "Select or create a project to watch file changes."}
          </p>
        ) : (
          <ul className="mt-2 flex flex-col gap-1 font-mono text-[11px]">
            {recentActivity.map((item, idx) => (
              <li
                key={`${item.projectId}-${item.path}-${idx}`}
                className="flex items-center justify-between gap-2 text-[var(--color-muted)]"
              >
                <span className="truncate text-[var(--color-text)]">{item.path}</span>
                <span className="shrink-0 rounded bg-white/5 px-1.5 py-0.5 text-[10px]">
                  {item.kind}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Admin Confirmation Modal */}
      {adminPrompt && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={adminPrompt.title}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
        >
          <div className="glass-card flex w-full max-w-md flex-col gap-4 border-[var(--color-warn)]/30 bg-[#0F1218] p-5">
            <div className="flex items-start gap-3">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--color-warn)]/15 text-[var(--color-warn)]">
                <ShieldAlert className="h-4 w-4" aria-hidden="true" />
              </div>
              <div>
                <h3 className="text-sm font-semibold text-[var(--color-text)]">
                  {adminPrompt.title}
                </h3>
                <p className="mt-1 text-xs leading-relaxed text-[var(--color-muted)]">
                  {adminPrompt.reason}
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setAdminPrompt(null)}
                className="rounded-[var(--radius-button)] border border-[var(--color-border)] px-3 py-1.5 text-xs font-medium text-[var(--color-muted)] hover:bg-[var(--color-surface-hover)] hover:text-[var(--color-text)]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  const cmd = adminPrompt.command;
                  setAdminPrompt(null);
                  void onRunCommand({ kind: cmd });
                }}
                className="rounded-[var(--radius-button)] bg-[var(--color-amber)] px-3.5 py-1.5 text-xs font-semibold text-[#0B0D11] hover:bg-[var(--color-orange)]"
              >
                Continue & run
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
