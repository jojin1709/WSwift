import { useCallback, useEffect, useState } from "react";
import { Titlebar } from "./Titlebar";
import { Rail, type NavPage } from "./Rail";
import { Sidebar } from "./Sidebar";
import { LogDrawer } from "./LogDrawer";
import { DoctorDashboard } from "@/features/doctor/DoctorDashboard";
import { SetupWizard } from "@/features/doctor/SetupWizard";
import { useShortcuts } from "@/hooks/useShortcuts";
import { useRun } from "@/hooks/useRun";
import {
  convertToWslPath,
  isAppError,
  openExternalUrl,
  pickXcodeXip,
  runAllChecks,
  runSingleCheck,
  type DoctorCheckResult,
  type StartRunRequest,
} from "@/lib/tauri";

export function App() {
  const [activePage, setActivePage] = useState<NavPage>("dashboard");
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [logsOpen, setLogsOpen] = useState(false);

  const [checks, setChecks] = useState<DoctorCheckResult[]>([]);
  const [loadingIds, setLoadingIds] = useState<Set<string>>(new Set());
  const [isCheckingAll, setIsCheckingAll] = useState(false);
  const [doctorError, setDoctorError] = useState<string | null>(null);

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

  const handleRecheckAll = useCallback(async () => {
    setIsCheckingAll(true);
    setDoctorError(null);
    setLoadingIds((prev) => new Set([...prev, ...checks.map((c) => c.id)]));
    try {
      const results = await runAllChecks();
      setChecks(results);
    } catch (err) {
      setDoctorError(
        isAppError(err) ? err.message : "Could not run environment checks."
      );
    } finally {
      setIsCheckingAll(false);
      setLoadingIds(new Set());
    }
  }, [checks]);

  const handleRecheckOne = useCallback(async (id: string) => {
    setDoctorError(null);
    setLoadingIds((prev) => new Set(prev).add(id));
    try {
      const result = await runSingleCheck(id);
      setChecks((prev) => prev.map((c) => (c.id === id ? result : c)));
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
  }, []);

  useEffect(() => {
    let active = true;
    setIsCheckingAll(true);
    runAllChecks()
      .then((results) => {
        if (active) setChecks(results);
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
  }, []);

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
    setDoctorError(null);
    try {
      const selected = await pickXcodeXip();
      if (!selected) return;
      const wslPath = await convertToWslPath(selected);
      setWizardOpen(false);
      setLogsOpen(true);
      await startRun({
        program: "wsl",
        args: ["-e", "xtool", "sdk", "install", wslPath],
        label: "xtool sdk install",
      });
    } catch (err) {
      setDoctorError(
        isAppError(err) ? err.message : "Could not start Xcode.xip SDK install."
      );
    }
  }, [startRun]);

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

        {sidebarOpen && <Sidebar />}
      </div>

      <SetupWizard
        key={wizardStep}
        open={wizardOpen}
        initialStep={wizardStep}
        isStartingRun={isStarting}
        onClose={() => setWizardOpen(false)}
        onRunCommand={handleRunCommand}
        onOpenUrl={handleOpenUrl}
        onSelectXip={handleSelectXip}
      />
    </div>
  );
}
