import { useCallback, useEffect, useState } from "react";
import { ShieldAlert } from "lucide-react";
import { Titlebar } from "./Titlebar";
import { Rail, type NavPage } from "./Rail";
import { Sidebar } from "./Sidebar";
import { LogDrawer } from "./LogDrawer";
import { DoctorDashboard } from "@/features/doctor/DoctorDashboard";
import { SetupWizard } from "@/features/doctor/SetupWizard";
import { useShortcuts } from "@/hooks/useShortcuts";
import { useRun } from "@/hooks/useRun";
import {
  attachUsbipdDevice,
  convertToWslPath,
  createWslUser,
  getTargetWslDistro,
  getTargetWslUser,
  isAppError,
  listUsbipdDevices,
  openExternalUrl,
  pickXcodeXip,
  runAllChecks,
  runSingleCheck,
  type DoctorCheckResult,
  type StartRunRequest,
  type UsbipDevice,
} from "@/lib/tauri";

export function App() {
  const [activePage, setActivePage] = useState<NavPage>("dashboard");
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [logsOpen, setLogsOpen] = useState(false);

  const [checks, setChecks] = useState<DoctorCheckResult[]>([]);
  const [targetDistro, setTargetDistro] = useState<string | null>(null);
  const [targetUser, setTargetUser] = useState<string | null>(null);
  const [loadingIds, setLoadingIds] = useState<Set<string>>(new Set());
  const [isCheckingAll, setIsCheckingAll] = useState(false);
  const [doctorError, setDoctorError] = useState<string | null>(null);

  const [usbipDevices, setUsbipDevices] = useState<UsbipDevice[]>([]);
  const [usbipLoading, setUsbipLoading] = useState(false);
  const [usbipError, setUsbipError] = useState<string | null>(null);
  const [bindBusidPrompt, setBindBusidPrompt] = useState<string | null>(null);

  const [wizardOpen, setWizardOpen] = useState(false);
  const [wizardStep, setWizardStep] = useState(0);

  const {
    runs,
    activeRun,
    activeRunId,
    isStarting,
    error: runError,
    setActiveRunId,
    startRun,
    cancelRun,
    clearRun,
    closeRun,
    clearError,
    subscribe,
    getRunText,
  } = useRun();

  const refreshTargetDistro = useCallback(async () => {
    try {
      const [distro, user] = await Promise.all([
        getTargetWslDistro(),
        getTargetWslUser(),
      ]);
      setTargetDistro(distro);
      setTargetUser(user);
    } catch {
      // Ignore outside Tauri runtime
    }
  }, []);

  const refreshUsbip = useCallback(async () => {
    setUsbipLoading(true);
    setUsbipError(null);
    try {
      const devices = await listUsbipdDevices();
      setUsbipDevices(devices);
    } catch (err) {
      setUsbipDevices([]);
      setUsbipError(
        isAppError(err) ? err.message : "Could not list USBIPD devices."
      );
    } finally {
      setUsbipLoading(false);
    }
  }, []);

  const handleRecheckAll = useCallback(async () => {
    setIsCheckingAll(true);
    setDoctorError(null);
    setLoadingIds((prev) => new Set([...prev, ...checks.map((c) => c.id)]));
    try {
      const results = await runAllChecks();
      setChecks(results);
      await refreshTargetDistro();
    } catch (err) {
      setDoctorError(
        isAppError(err) ? err.message : "Could not run environment checks."
      );
    } finally {
      setIsCheckingAll(false);
      setLoadingIds(new Set());
    }
  }, [checks, refreshTargetDistro]);

  const handleRecheckOne = useCallback(
    async (id: string) => {
      setDoctorError(null);
      setLoadingIds((prev) => new Set(prev).add(id));
      try {
        const result = await runSingleCheck(id);
        setChecks((prev) => prev.map((c) => (c.id === id ? result : c)));
        if (id === "wsl_distros") {
          await refreshTargetDistro();
        }
      } catch (err) {
        setDoctorError(
          isAppError(err) ? err.message : `Could not re-check ${id}.`
        );
      } finally {
        setLoadingIds((prev) => {
          const next = new Set(prev);
          next.delete(id);
          return next;
        });
      }
    },
    [refreshTargetDistro]
  );

  useEffect(() => {
    let active = true;
    setIsCheckingAll(true);
    runAllChecks()
      .then(async (results) => {
        if (!active) return;
        setChecks(results);
        await refreshTargetDistro();
        await refreshUsbip();
      })
      .catch(() => {
        // Ignore outside Tauri runtime (e.g. plain Vite browser preview)
      })
      .finally(() => {
        if (active) setIsCheckingAll(false);
      });
    return () => {
      active = false;
    };
  }, [refreshTargetDistro, refreshUsbip]);

  const handleRunCommand = useCallback(
    async (request: StartRunRequest) => {
      setLogsOpen(true);
      await startRun(request);
    },
    [startRun]
  );

  const handleOpenUrl = useCallback(async (url: string) => {
    try {
      await openExternalUrl(url);
    } catch (err) {
      setDoctorError(
        isAppError(err) ? err.message : "Could not open the link in your browser."
      );
    }
  }, []);

  const handleSelectXip = useCallback(async () => {
    if (!targetDistro) {
      setWizardStep(0);
      setWizardOpen(true);
      return;
    }

    setDoctorError(null);
    try {
      const selected = await pickXcodeXip();
      if (!selected) return;
      const wslPath = await convertToWslPath(selected);
      setWizardOpen(false);
      setLogsOpen(true);
      const args = targetUser
        ? [
            "-d",
            targetDistro,
            "-u",
            targetUser,
            "-e",
            "bash",
            "-lc",
            '[ -f "$HOME/.local/share/swiftly/env.sh" ] && . "$HOME/.local/share/swiftly/env.sh"; export PATH="$HOME/.local/bin:$PATH"; xtool sdk install "$1"',
            "--",
            wslPath,
          ]
        : [
            "-d",
            targetDistro,
            "-e",
            "bash",
            "-lc",
            '[ -f "$HOME/.local/share/swiftly/env.sh" ] && . "$HOME/.local/share/swiftly/env.sh"; export PATH="$HOME/.local/bin:$PATH"; xtool sdk install "$1"',
            "--",
            wslPath,
          ];
      await startRun({
        program: "wsl",
        args,
        label: `xtool sdk install (${targetDistro})`,
      });
    } catch (err) {
      setDoctorError(
        isAppError(err) ? err.message : "Could not start Xcode.xip SDK install."
      );
    }
  }, [startRun, targetDistro, targetUser]);

  const handleCreateWslUser = useCallback(
    async (username: string) => {
      if (!targetDistro) {
        throw new Error("No usable Ubuntu WSL distro found.");
      }
      const saved = await createWslUser(targetDistro, username);
      setTargetUser(saved);
      return saved;
    },
    [targetDistro]
  );

  const handleAttachDevice = useCallback(
    async (busid: string) => {
      setUsbipError(null);
      try {
        await attachUsbipdDevice(busid);
        await refreshUsbip();
      } catch (err) {
        setUsbipError(
          isAppError(err) ? err.message : `Could not attach ${busid} to WSL.`
        );
      }
    },
    [refreshUsbip]
  );

  const handleOpenWizard = useCallback((initialStep = 0) => {
    setWizardStep(initialStep);
    setWizardOpen(true);
  }, []);

  const handleOpenPalette = useCallback(() => {
    // Command palette modal will be implemented in a later phase.
  }, []);

  const handleToggleLogs = useCallback(() => {
    setLogsOpen((prev) => !prev);
  }, []);

  const handleToggleSidebar = useCallback(() => {
    setSidebarOpen((prev) => !prev);
  }, []);

  const handleTestRun = useCallback(() => {
    void handleRunCommand({
      program: "ping",
      args: ["-n", "5", "127.0.0.1"],
      label: "ping 127.0.0.1",
    });
  }, [handleRunCommand]);

  useShortcuts({
    onCommandPalette: handleOpenPalette,
    onToggleLogs: handleToggleLogs,
    onToggleSidebar: handleToggleSidebar,
  });

  const combinedError = doctorError ?? runError?.message ?? null;

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-[var(--color-bg)] text-[var(--color-text)]">
      <Titlebar onOpenPalette={handleOpenPalette} />

      <div className="flex min-h-0 flex-1 overflow-hidden">
        <Rail activePage={activePage} onSelectPage={setActivePage} />

        <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
          <main className="min-h-0 flex-1 overflow-auto p-6">
            <DoctorDashboard
              checks={checks}
              targetDistro={targetDistro}
              loadingIds={loadingIds}
              isCheckingAll={isCheckingAll}
              isStartingRun={isStarting}
              errorMessage={combinedError}
              onRecheckAll={() => void handleRecheckAll()}
              onRecheckOne={(id) => void handleRecheckOne(id)}
              onOpenWizard={handleOpenWizard}
              onRunCommand={handleRunCommand}
              onOpenUrl={handleOpenUrl}
              onSelectXip={handleSelectXip}
              onTestRun={handleTestRun}
              onClearError={() => {
                setDoctorError(null);
                clearError();
              }}
            />
          </main>

          <LogDrawer
            open={logsOpen}
            onToggle={handleToggleLogs}
            runs={runs}
            activeRun={activeRun}
            activeRunId={activeRunId}
            onSelectRun={(id) => {
              setActiveRunId(id);
              setLogsOpen(true);
            }}
            onCloseRun={closeRun}
            onClearRun={clearRun}
            onCancelRun={(id) => void cancelRun(id)}
            getRunText={getRunText}
            subscribe={subscribe}
          />
        </div>

        {sidebarOpen && (
          <Sidebar
            targetDistro={targetDistro}
            targetUser={targetUser}
            usbipDevices={usbipDevices}
            usbipLoading={usbipLoading}
            usbipError={usbipError}
            onRefreshUsbip={() => void refreshUsbip()}
            onBindDevice={(busid) => setBindBusidPrompt(busid)}
            onAttachDevice={(busid) => void handleAttachDevice(busid)}
            onRunCommand={handleRunCommand}
          />
        )}
      </div>

      <SetupWizard
        key={wizardStep}
        open={wizardOpen}
        initialStep={wizardStep}
        targetDistro={targetDistro}
        targetUser={targetUser}
        usbipDevices={usbipDevices}
        usbipLoading={usbipLoading}
        isStartingRun={isStarting}
        activeRun={activeRun}
        onClose={() => setWizardOpen(false)}
        onRunCommand={handleRunCommand}
        onOpenUrl={handleOpenUrl}
        onSelectXip={handleSelectXip}
        onCancelRun={(id) => void cancelRun(id)}
        onCreateWslUser={handleCreateWslUser}
        onRefreshUsbip={() => void refreshUsbip()}
        onBindDevice={(busid) => setBindBusidPrompt(busid)}
        onAttachDevice={(busid) => void handleAttachDevice(busid)}
      />

      {/* Admin confirmation modal for usbipd bind */}
      {bindBusidPrompt && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Bind USB device for WSL"
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
        >
          <div className="glass-card flex w-full max-w-md flex-col gap-4 border-[var(--color-warn)]/30 bg-[#0F1218] p-5">
            <div className="flex items-start gap-3">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--color-warn)]/15 text-[var(--color-warn)]">
                <ShieldAlert className="h-4 w-4" aria-hidden="true" />
              </div>
              <div>
                <h3 className="text-sm font-semibold text-[var(--color-text)]">
                  Bind USB device {bindBusidPrompt}
                </h3>
                <p className="mt-1 text-xs leading-relaxed text-[var(--color-muted)]">
                  Binding a USB device via <code className="font-mono">usbipd bind --busid {bindBusidPrompt}</code> requires administrator permission (UAC). Once bound, click <strong>Attach to WSL</strong>.
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setBindBusidPrompt(null)}
                className="rounded-[var(--radius-button)] border border-[var(--color-border)] px-3 py-1.5 text-xs font-medium text-[var(--color-muted)] hover:bg-[var(--color-surface-hover)] hover:text-[var(--color-text)]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  const busid = bindBusidPrompt;
                  setBindBusidPrompt(null);
                  void handleRunCommand({
                    program: "usbipd",
                    args: ["bind", "--busid", busid],
                    label: `usbipd bind ${busid}`,
                  });
                }}
                className="rounded-[var(--radius-button)] bg-[var(--color-amber)] px-3.5 py-1.5 text-xs font-semibold text-[#0B0D11] hover:bg-[var(--color-orange)]"
              >
                Continue &amp; bind
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
