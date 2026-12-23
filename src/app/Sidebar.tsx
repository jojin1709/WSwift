// SPDX-License-Identifier: AGPL-3.0-only
import {
  Smartphone,
  Cloud,
  Terminal,
  Zap,
  RefreshCw,
  ShieldAlert,
  FolderOpen,
  Code2,
  Loader2,
} from "lucide-react";
import type { Project, UsbipDevice } from "@/lib/tauri";

interface SidebarProps {
  targetDistro: string | null;
  targetUser: string | null;
  activeProject: Project | null;
  usbipDevices: UsbipDevice[];
  usbipLoading: boolean;
  usbipError: string | null;
  onRefreshUsbip: () => void;
  onBindDevice: (busid: string) => void;
  onAttachDevice: (busid: string) => void;
  cloudBuilding: boolean;
  onBuildCloud: () => void;
  onBuildLocalIos: () => void;
  localBuildEnabled: boolean;
  localBuildReason: string | null;
  onOpenFolderActive: () => void;
  onOpenVsCodeActive: () => void;
  onRecheckDoctor: () => void;
}

export function Sidebar({
  targetDistro,
  targetUser,
  activeProject,
  usbipDevices,
  usbipLoading,
  usbipError,
  onRefreshUsbip,
  onBindDevice,
  onAttachDevice,
  cloudBuilding,
  onBuildCloud,
  onBuildLocalIos,
  localBuildEnabled,
  localBuildReason,
  onOpenFolderActive,
  onOpenVsCodeActive,
  onRecheckDoctor,
}: SidebarProps) {
  const appleDevices = usbipDevices.filter((d) => d.isApple);
  const anyAttachedApple = appleDevices.some(
    (d) => d.state.toLowerCase() === "attached"
  );

  return (
    <aside
      aria-label="Status sidebar"
      className="flex w-[300px] shrink-0 flex-col gap-3 overflow-y-auto border-l border-[var(--color-border)] bg-[var(--color-bg)] p-3"
    >
      {/* iPhone status & USBIPD card */}
      <section className="glass-card p-3.5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-xs font-medium text-[var(--color-text)]">
            <Smartphone
              className={`h-4 w-4 ${anyAttachedApple ? "text-[var(--color-ok)]" : "text-[var(--color-muted)]"}`}
              aria-hidden="true"
            />
            <span>iPhone (USBIPD)</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span
              className={`h-2 w-2 rounded-full ${
                anyAttachedApple
                  ? "bg-[var(--color-ok)]"
                  : appleDevices.length > 0
                    ? "bg-[var(--color-warn)]"
                    : "bg-[var(--color-muted)]"
              }`}
              title={
                anyAttachedApple
                  ? "Attached to WSL"
                  : appleDevices.length > 0
                    ? "Detected, not attached"
                    : "No Apple device detected"
              }
            />
            <button
              type="button"
              onClick={onRefreshUsbip}
              disabled={usbipLoading}
              aria-label="Refresh USB devices"
              title="Refresh USB devices"
              className="rounded p-1 text-[var(--color-muted)] hover:bg-[var(--color-surface-hover)] hover:text-[var(--color-text)] disabled:opacity-40"
            >
              <RefreshCw
                className={`h-3 w-3 ${usbipLoading ? "animate-spin" : ""}`}
                aria-hidden="true"
              />
            </button>
          </div>
        </div>

        {usbipError ? (
          <p className="mt-2 text-[11px] leading-relaxed text-[var(--color-muted)]">
            {usbipError}
          </p>
        ) : usbipDevices.length === 0 ? (
          <p className="mt-2 text-[11px] text-[var(--color-muted)]">
            No USB devices reported yet. Click refresh after plugging in your iPhone.
          </p>
        ) : (
          <div className="mt-2.5 flex flex-col gap-2">
            {usbipDevices.map((dev) => {
              const attached = dev.state.toLowerCase() === "attached";
              const shared = dev.state.toLowerCase() === "shared";
              return (
                <div
                  key={dev.busid}
                  className={`rounded-lg border p-2 text-[11px] ${
                    dev.isApple
                      ? "border-[var(--color-amber)]/40 bg-[var(--color-amber)]/10"
                      : "border-[var(--color-border)] bg-[var(--color-surface)]"
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="font-mono font-semibold text-[var(--color-text)]">
                      {dev.busid}
                    </span>
                    <span
                      className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${
                        dev.isApple
                          ? "bg-[var(--color-amber)]/20 text-[var(--color-amber)]"
                          : "bg-white/5 text-[var(--color-muted)]"
                      }`}
                    >
                      {dev.isApple ? "Apple · " : ""}
                      {dev.state}
                    </span>
                  </div>
                  <p className="mt-1 truncate text-[var(--color-muted)]" title={dev.device}>
                    {dev.device} ({dev.vidPid})
                  </p>
                  <div className="mt-2 flex items-center gap-1.5">
                    {!shared && !attached && (
                      <button
                        type="button"
                        onClick={() => onBindDevice(dev.busid)}
                        className="inline-flex items-center gap-1 rounded border border-[var(--color-border)] bg-[var(--color-surface)] px-2 py-0.5 text-[10px] font-medium text-[var(--color-text)] hover:border-[var(--color-warn)]/40 hover:text-[var(--color-warn)]"
                        title="Requires Admin privileges"
                      >
                        <ShieldAlert className="h-2.5 w-2.5" aria-hidden="true" />
                        <span>Bind</span>
                      </button>
                    )}
                    {!attached && (
                      <button
                        type="button"
                        onClick={() => onAttachDevice(dev.busid)}
                        className="rounded bg-[var(--color-amber)] px-2 py-0.5 text-[10px] font-semibold text-[#0B0D11] hover:bg-[var(--color-orange)]"
                      >
                        Attach to WSL
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Cloud Mac card */}
      <section className="glass-card p-3.5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-xs font-medium text-[var(--color-text)]">
            <Cloud className="h-4 w-4 text-[var(--color-muted)]" aria-hidden="true" />
            <span>Cloud Mac</span>
          </div>
          <span
            className={`h-2 w-2 rounded-full ${
              activeProject?.lastCloudStatus === "success"
                ? "bg-[var(--color-ok)]"
                : activeProject?.lastCloudStatus === "failure"
                  ? "bg-[var(--color-error)]"
                  : activeProject?.lastCloudStatus === "in_progress" ||
                      activeProject?.lastCloudStatus === "queued"
                    ? "animate-pulse bg-[var(--color-amber)]"
                    : "bg-[var(--color-muted)]"
            }`}
            title={activeProject?.lastCloudStatus ?? "Not run yet"}
          />
        </div>
        {activeProject?.githubRepo ? (
          <div className="mt-2 flex flex-col gap-1 text-[11px] text-[var(--color-muted)]">
            <p className="truncate font-mono text-[var(--color-text)]">
              {activeProject.githubRepo}
            </p>
            <p>
              Status: {activeProject.lastCloudStatus ?? "ready"}
              {activeProject.lastCloudMinutes
                ? ` · ~${activeProject.lastCloudMinutes} min`
                : ""}
            </p>
          </div>
        ) : (
          <p className="mt-2 text-xs text-[var(--color-muted)]">
            Link a GitHub repo on the Cloud tab to build unsigned IPAs on{" "}
            <code className="font-mono">macos-latest</code>.
          </p>
        )}
      </section>

      {/* WSL card */}
      <section className="glass-card p-3.5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-xs font-medium text-[var(--color-text)]">
            <Terminal className="h-4 w-4 text-[var(--color-muted)]" aria-hidden="true" />
            <span>WSL2 Target</span>
          </div>
          <span
            className={`h-2 w-2 rounded-full ${
              targetDistro ? "bg-[var(--color-ok)]" : "bg-[var(--color-warn)]"
            }`}
            title={targetDistro ? `Using ${targetDistro}` : "Needs Ubuntu"}
          />
        </div>
        <p className="mt-2 text-xs text-[var(--color-muted)]">
          {targetDistro
            ? `Distro: ${targetDistro}${targetUser ? ` · User: ${targetUser}` : ""}`
            : "Needs Ubuntu (docker-desktop is ignored)."}
        </p>
      </section>

      {/* Quick actions card */}
      <section className="glass-card p-3.5">
        <div className="flex items-center gap-2 text-xs font-medium text-[var(--color-text)]">
          <Zap className="h-4 w-4 text-[var(--color-amber)]" aria-hidden="true" />
          <span>Quick Actions</span>
        </div>
        <div className="mt-2.5 flex flex-col gap-1.5">
          <button
            type="button"
            disabled={cloudBuilding}
            onClick={onBuildCloud}
            className="amber-glow inline-flex items-center gap-1.5 rounded-[var(--radius-button)] bg-[var(--color-amber)] px-3 py-1.5 text-[11px] font-semibold text-[#0B0D11] hover:bg-[var(--color-orange)] disabled:opacity-50"
          >
            {cloudBuilding ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <Cloud className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span>{cloudBuilding ? "Building on Cloud Mac..." : "Build on Cloud Mac"}</span>
          </button>
          <button
            type="button"
            disabled={!localBuildEnabled}
            onClick={onBuildLocalIos}
            title={localBuildEnabled ? "xtool dev build --ipa inside WSL" : (localBuildReason ?? undefined)}
            className="inline-flex items-center gap-1.5 rounded-[var(--radius-button)] border border-[var(--color-amber)]/50 bg-[var(--color-amber)]/12 px-3 py-1.5 text-[11px] font-semibold text-[var(--color-amber)] hover:bg-[var(--color-amber)]/20 disabled:opacity-40"
          >
            <Smartphone className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Build iOS app locally</span>
          </button>
          <button
            type="button"
            disabled={!activeProject}
            onClick={onOpenFolderActive}
            title={activeProject ? "Open the active project folder" : "Select a project first"}
            className="inline-flex items-center gap-1.5 rounded-[var(--radius-button)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-1.5 text-[11px] font-medium text-[var(--color-text)] hover:bg-[var(--color-surface-hover)] disabled:opacity-40"
          >
            <FolderOpen className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Open project folder</span>
          </button>
          <button
            type="button"
            disabled={!activeProject}
            onClick={onOpenVsCodeActive}
            title={activeProject ? "Open the active project in VS Code" : "Select a project first"}
            className="inline-flex items-center gap-1.5 rounded-[var(--radius-button)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-1.5 text-[11px] font-medium text-[var(--color-text)] hover:bg-[var(--color-surface-hover)] disabled:opacity-40"
          >
            <Code2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Open VS Code</span>
          </button>
          <button
            type="button"
            onClick={onRecheckDoctor}
            className="inline-flex items-center gap-1.5 rounded-[var(--radius-button)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-1.5 text-[11px] font-medium text-[var(--color-text)] hover:bg-[var(--color-surface-hover)]"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Re-check Doctor</span>
          </button>
        </div>
      </section>
    </aside>
  );
}
