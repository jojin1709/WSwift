// SPDX-License-Identifier: AGPL-3.0-only
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { ShieldAlert, Loader2, Wand2, X } from "lucide-react";
import { Titlebar } from "./Titlebar";
import { Rail, type NavPage } from "./Rail";
import { Sidebar } from "./Sidebar";
import { DoctorDashboard } from "@/features/doctor/DoctorDashboard";
import { SetupWizard } from "@/features/doctor/SetupWizard";
import { ProjectsPage } from "@/features/projects/ProjectsPage";
import { CloudPage } from "@/features/cloud/CloudPage";
import { BuildPage } from "@/features/build/BuildPage";
import { CommandPalette } from "@/features/palette/CommandPalette";
import { SettingsPage } from "@/features/settings/SettingsPage";
import { DevicesPage } from "@/features/devices/DevicesPage";
import { PreviewPage } from "@/features/preview/PreviewPage";
import type { PaletteCommand } from "@/features/palette/paletteFilter";
import { Toasts, type ToastItem } from "@/components/Toasts";
import { ShortcutsHelp } from "@/components/ShortcutsHelp";
import { shouldShowSetupBanner } from "@/lib/setupBanner";
import {
  buildNotificationText,
  shouldNotifyBuildFinished,
  type BuildOutcome,
} from "@/lib/buildNotification";
import {
  cloudPreviewAvailability,
  localIosBuildAvailability,
  windowsSwiftAvailability,
} from "@/lib/localBuild";
import { oneDriveWarning, RECOMMENDED_PROJECTS_DIR } from "@/lib/oneDrive";
import { ErrorPanel } from "@/components/ErrorPanel";
import { useShortcuts } from "@/hooks/useShortcuts";
import { useRun } from "@/hooks/useRun";
import {
  addProject,
  attachUsbipdDevice,
  cancelCloudBuild,
  createGithubRepo,
  createProject,
  createWslUser,
  deleteGithubToken,
  dispatchCloudBuild,
  dispatchPreviewBuild,
  downloadCloudArtifact,
  downloadPreviewArtifact,
  finishRunHistory,
  formatAppError,
  getActiveProjectId,
  getAppSettings,
  getGithubAuthStatus,
  getTargetWslDistro,
  getTargetWslUser,
  injectPreviewWorkflowAndPush,
  injectWorkflowAndPush,
  isAppError,
  isWindowFocused,
  linkProjectRepo,
  listPreviewHistory,
  listProjects,
  moveProject,
  listRunHistory,
  listUsbipdDevices,
  onLocalBuildArtifact,
  onProjectFileChanged,
  openExternalUrl,
  openInVsCode,
  openProjectFolder,
  pickXcodeXip,
  pollCloudRun,
  pollPreviewRun,
  recordRunStart,
  removeProject,
  runAllChecks,
  runSingleCheck,
  saveGithubToken,
  sendBuildNotification,
  setActiveProject,
  setAppSetting,
  setTargetWslDistro,
  setTargetWslUser as ipcSetTargetWslUser,
  type AppError,
  type AppSettings,
  type CloudArtifactResult,
  type CloudRunStatus,
  type CreateProjectRequest,
  type DoctorCheckResult,
  type GitHubAuthStatus,
  type Project,
  type PreviewArtifactResult,
  type ProjectFileEvent,
  type RunHistoryEntry,
  type StartRunRequest,
  type UsbipDevice,
} from "@/lib/tauri";

const LogDrawer = lazy(() =>
  import("./LogDrawer").then((mod) => ({ default: mod.LogDrawer }))
);
const QuickEditor = lazy(() =>
  import("@/features/editor/QuickEditor").then((mod) => ({
    default: mod.QuickEditor,
  }))
);

function newLocalId(prefix: string): string {
  const uuid =
    typeof globalThis.crypto?.randomUUID === "function"
      ? globalThis.crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  return `${prefix}-${uuid}`;
}

/** Final summary text persisted in the runs table for a cloud build, so a
 * past run opened from Build history shows its steps/URL/artifact instead
 * of an empty log. Git/API error text passed in here is already redacted
 * by the Rust backend. */
function cloudRunSummary(args: {
  projectName: string;
  status: string;
  startedAtMs: number;
  htmlUrl?: string | null;
  steps?: { name: string; status: string; conclusion: string | null }[];
  artifact?: CloudArtifactResult | null;
  errorText?: string | null;
}): string {
  const durationSecs = Math.max(0, Math.round((Date.now() - args.startedAtMs) / 1000));
  const lines = [
    `Cloud Mac build — ${args.projectName}`,
    `Status: ${args.status}`,
    `Duration: ${durationSecs}s`,
  ];
  if (args.htmlUrl) lines.push(`GitHub run: ${args.htmlUrl}`);
  if (args.steps && args.steps.length > 0) {
    lines.push("", "Steps:");
    for (const step of args.steps) {
      lines.push(`- ${step.name}: ${step.conclusion ?? step.status}`);
    }
  }
  if (args.artifact) {
    lines.push(
      "",
      `Artifact: ${args.artifact.artifactName} (unsigned IPA)`,
      `Output: ${args.artifact.outputDir}`
    );
    for (const file of args.artifact.extractedFiles) lines.push(`- ${file}`);
  }
  if (args.errorText && args.errorText.trim().length > 0) {
    lines.push("", "Error:", args.errorText.trim());
  }
  return lines.join("\n");
}

/** Doctor checks that are nice-to-have, not required for first-run setup. */
const OPTIONAL_CHECK_IDS = new Set(["swift_windows", "github_token"]);

const DEFAULT_APP_SETTINGS: AppSettings = {
  wslDistro: null,
  wslUser: null,
  defaultParentDir: "C:\\wswift-projects",
  editorFontSize: 13,
  editorWordWrap: false,
  reduceMotion: false,
  wizardCompleted: false,
  setupBannerDismissed: false,
  notifyBuildFinished: true,
  githubOauthClientId: null,
};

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

  const [appSettings, setAppSettings] = useState<AppSettings>(DEFAULT_APP_SETTINGS);
  const [settingsLoaded, setSettingsLoaded] = useState(false);
  const [runHistory, setRunHistory] = useState<RunHistoryEntry[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);
  const [recentActivity, setRecentActivity] = useState<ProjectFileEvent[]>([]);

  const [githubAuth, setGithubAuth] = useState<GitHubAuthStatus>({
    authenticated: false,
    login: null,
    id: null,
    avatarUrl: null,
  });
  const [cloudRun, setCloudRun] = useState<CloudRunStatus | null>(null);
  const [cloudArtifact, setCloudArtifact] = useState<CloudArtifactResult | null>(null);
  const [cloudBuilding, setCloudBuilding] = useState(false);
  const [cloudStatusMsg, setCloudStatusMsg] = useState<string | null>(null);
  const [previewBuilding, setPreviewBuilding] = useState(false);
  const [previewRun, setPreviewRun] = useState<CloudRunStatus | null>(null);
  const [previewArtifact, setPreviewArtifact] = useState<PreviewArtifactResult | null>(null);
  const [previewError, setPreviewError] = useState<AppError | null>(null);
  const [previewStatusMsg, setPreviewStatusMsg] = useState<string | null>(null);
  const [previewHistory, setPreviewHistory] = useState<PreviewArtifactResult[]>([]);
  const previewRunIdRef = useRef<number | null>(null);
  const previewCancelRef = useRef(false);
  const [cloudError, setCloudError] = useState<AppError | null>(null);
  const [lastSuccessfulCloudRunId, setLastSuccessfulCloudRunId] = useState<number | null>(null);
  const cloudCancelRequestedRef = useRef(false);
  const cloudGithubRunIdRef = useRef<number | null>(null);

  const [usbipDevices, setUsbipDevices] = useState<UsbipDevice[]>([]);
  const [usbipLoading, setUsbipLoading] = useState(false);
  const [usbipError, setUsbipError] = useState<string | null>(null);
  const [bindBusidPrompt, setBindBusidPrompt] = useState<string | null>(null);

  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const pushToast = useCallback((toast: Omit<ToastItem, "id">) => {
    const id =
      typeof globalThis.crypto?.randomUUID === "function"
        ? globalThis.crypto.randomUUID()
        : `toast-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    setToasts((prev) => [...prev.slice(-3), { ...toast, id }]);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  // Pre-build guard: warn (toast + Fix-it panel with Move helper) when the
  // project folder is inside OneDrive, which can break git/SwiftPM/WSL.
  const warnIfProjectInOneDrive = useCallback(
    (project: Project | null) => {
      if (!project) return;
      const warning = oneDriveWarning(project.path);
      if (!warning) return;
      pushToast({
        kind: "info",
        title: "Project is inside OneDrive",
        message: `Builds can fail from OneDrive locks. Move it to ${RECOMMENDED_PROJECTS_DIR}.`,
      });
      setOneDrivePrompt(warning);
    },
    [pushToast]
  );

  const [paletteOpen, setPaletteOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [editorTarget, setEditorTarget] = useState<{ path: string; line: number } | null>(
    null
  );
  const [oneDrivePrompt, setOneDrivePrompt] = useState<AppError | null>(null);
  const [movingProject, setMovingProject] = useState(false);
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
    appendLogRun,
  } = useRun();

  const refreshAppSettings = useCallback(async () => {
    try {
      const loaded = await getAppSettings();
      setAppSettings(loaded);
      if (loaded.wslDistro) setTargetDistro(loaded.wslDistro);
      if (loaded.wslUser) setTargetUser(loaded.wslUser);
    } catch {
      // Ignore outside Tauri runtime
    } finally {
      setSettingsLoaded(true);
    }
  }, []);

  useEffect(() => {
    void refreshAppSettings();
  }, [refreshAppSettings]);

  const handleSaveAppSetting = useCallback(
    async (key: string, value: string) => {
      await setAppSetting(key, value);
      await refreshAppSettings();
    },
    [refreshAppSettings]
  );

  const handleSaveDistro = useCallback(
    async (distro: string) => {
      const saved = await setTargetWslDistro(distro);
      setTargetDistro(saved);
      await refreshAppSettings();
    },
    [refreshAppSettings]
  );

  const handleSaveWslUser = useCallback(
    async (username: string) => {
      const saved = await ipcSetTargetWslUser(username);
      setTargetUser(saved);
      await refreshAppSettings();
    },
    [refreshAppSettings]
  );

  const refreshRunHistory = useCallback(async () => {
    try {
      setRunHistory(await listRunHistory());
    } catch {
      // Ignore outside Tauri runtime
    }
  }, []);

  const refreshProjects = useCallback(async () => {
    try {
      const [list, activeId] = await Promise.all([
        listProjects(),
        getActiveProjectId(),
      ]);
      setProjects(list);
      setActiveProjectId(activeId && activeId.length > 0 ? activeId : list[0]?.id ?? null);
    } catch {
      // Ignore outside Tauri runtime
    }
  }, []);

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

  useEffect(() => {
    let active = true;
    let unlisten: (() => void) | undefined;
    onProjectFileChanged((event) => {
      if (!active) return;
      setRecentActivity((prev) => [event, ...prev].slice(0, 12));
    })
      .then((fn) => {
        if (active) unlisten = fn;
        else fn();
      })
      .catch(() => {
        // Ignore outside Tauri runtime
      });
    return () => {
      active = false;
      unlisten?.();
    };
  }, []);

  useEffect(() => {
    if (activePage === "build") {
      void refreshRunHistory();
    }
  }, [activePage, refreshRunHistory]);

  // Load the stored previews (commit + time, newest first) when the
  // Preview page opens or the active project changes.
  useEffect(() => {
    if (activePage !== "preview" || !activeProjectId) return;
    let active = true;
    listPreviewHistory(activeProjectId)
      .then((list) => {
        if (active) setPreviewHistory(list);
      })
      .catch(() => {
        // Ignore outside Tauri runtime
      });
    return () => {
      active = false;
    };
  }, [activePage, activeProjectId]);

  const handleOpenHistoryLogs = useCallback(
    (entry: RunHistoryEntry) => {
      const inMemory = runs.find((r) => r.runId === entry.id);
      if (inMemory) {
        setActiveRunId(inMemory.runId);
      } else {
        // Past run: show its stored summary log when one was saved,
        // otherwise say so plainly (with the GitHub URL when there is one).
        // The tab's status/exit code always come from the stored row.
        const storedLog = entry.logText?.trim();
        let text: string;
        if (storedLog) {
          text = entry.logText ?? "";
        } else {
          const lines = [
            entry.label || entry.kind,
            `Type: ${entry.kind}`,
            `Status: ${entry.status}${entry.exitCode !== null ? ` (exit ${entry.exitCode})` : ""}`,
            `Started: ${new Date(entry.startedAt * 1000).toLocaleString()}`,
            entry.durationSecs !== null ? `Duration: ${entry.durationSecs}s` : "Duration: —",
            "",
            "No detailed log was saved for this run",
          ];
          if (entry.url) lines.push(`GitHub run: ${entry.url}`);
          text = lines.join("\n");
        }
        appendLogRun(entry.label || "Run", text, {
          historyStatus: entry.status,
          exitCode: entry.exitCode,
        });
      }
      setLogsOpen(true);
    },
    [runs, appendLogRun, setActiveRunId]
  );

  const notifyIfUnfocused = useCallback(
    async (outcome: BuildOutcome, detail: string) => {
      try {
        const focused = await isWindowFocused();
        if (
          !shouldNotifyBuildFinished({
            enabled: appSettings.notifyBuildFinished,
            windowFocused: focused,
            outcome,
          })
        ) {
          return;
        }
        const { title, body } = buildNotificationText(outcome, detail);
        await sendBuildNotification(title, body);
      } catch {
        // Notifications are best-effort (unavailable outside Tauri runtime).
      }
    },
    [appSettings.notifyBuildFinished]
  );

  // Local (streamed) runs: notify when a run transitions out of running.
  const prevRunStatusRef = useRef<Map<string, string>>(new Map());
  useEffect(() => {
    for (const run of runs) {
      const prev = prevRunStatusRef.current.get(run.runId);
      if (prev === "running" && run.status !== "running") {
        const outcome: BuildOutcome =
          run.status === "cancelled"
            ? "cancelled"
            : run.exitCode === 0
              ? "success"
              : "failed";
        void notifyIfUnfocused(
          outcome,
          `${run.label}${run.exitCode !== null ? ` (exit ${run.exitCode})` : ""}`
        );
      }
      prevRunStatusRef.current.set(run.runId, run.status);
    }
  }, [runs, notifyIfUnfocused]);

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
    void refreshProjects();
    void getGithubAuthStatus()
      .then((status) => {
        if (active) setGithubAuth(status);
      })
      .catch(() => {});
    runAllChecks()
      .then(async (results) => {
        if (!active) return;
        setChecks(results);
        await refreshTargetDistro();
        await refreshUsbip();
      })
      .catch(() => {
        // Ignore outside Tauri runtime
      })
      .finally(() => {
        if (active) setIsCheckingAll(false);
      });
    return () => {
      active = false;
    };
  }, [refreshProjects, refreshTargetDistro, refreshUsbip]);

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
      setWizardOpen(false);
      setLogsOpen(true);
      await startRun({
        kind: { kind: "XtoolSdkInstall", xipPath: selected },
        historyKind: "wizard",
      });
    } catch (err) {
      setDoctorError(
        isAppError(err) ? err.message : "Could not start Xcode.xip SDK install."
      );
    }
  }, [startRun, targetDistro]);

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

  const handleAddProject = useCallback(
    async (path: string) => {
      const added = await addProject(path);
      setProjects((prev) => [added, ...prev.filter((p) => p.id !== added.id)]);
      setActiveProjectId(added.id);
      setRecentActivity([]);
    },
    []
  );

  const handleCreateProject = useCallback(
    async (request: CreateProjectRequest) => {
      const created = await createProject(request);
      setProjects((prev) => [created, ...prev.filter((p) => p.id !== created.id)]);
      setActiveProjectId(created.id);
      setRecentActivity([]);
      pushToast({
        kind: "success",
        title: "Project created",
        message: `${created.name} is ready.`,
      });
    },
    [pushToast]
  );

  const handleSetActiveProject = useCallback(async (id: string) => {
    const proj = await setActiveProject(id);
    setActiveProjectId(proj.id);
    setProjects((prev) =>
      [proj, ...prev.filter((p) => p.id !== proj.id)].sort(
        (a, b) => b.lastOpenedAt - a.lastOpenedAt
      )
    );
    setRecentActivity([]);
  }, []);

  const handleRemoveProject = useCallback(
    async (id: string) => {
      await removeProject(id);
      setProjects((prev) => {
        const next = prev.filter((p) => p.id !== id);
        if (activeProjectId === id) {
          setActiveProjectId(next[0]?.id ?? null);
          setRecentActivity([]);
        }
        return next;
      });
    },
    [activeProjectId]
  );

  const handleOpenVsCode = useCallback(async (id: string) => {
    try {
      await openInVsCode(id);
    } catch (err) {
      setDoctorError(
        isAppError(err) ? err.message : "Could not launch VS Code."
      );
    }
  }, []);

  const handleOpenFolder = useCallback(async (id: string) => {
    try {
      await openProjectFolder(id);
    } catch (err) {
      setDoctorError(
        isAppError(err) ? err.message : "Could not open project folder."
      );
    }
  }, []);

  // Move helper: copy the project out of OneDrive (build output skipped),
  // update its record, keep the old folder untouched.
  const handleMoveProject = useCallback(async () => {
    if (!activeProjectId) return;
    setMovingProject(true);
    try {
      const moved = await moveProject(activeProjectId, RECOMMENDED_PROJECTS_DIR);
      setProjects((prev) => prev.map((p) => (p.id === moved.id ? moved : p)));
      setOneDrivePrompt(null);
      pushToast({
        kind: "success",
        title: "Project moved",
        message: `Now at ${moved.path}. The old folder was left untouched.`,
        actionLabel: "Open folder",
        onAction: () => void handleOpenFolder(moved.id),
      });
    } catch (err) {
      pushToast({
        kind: "error",
        title: "Move failed",
        message: formatAppError(err, "Could not move the project."),
      });
    } finally {
      setMovingProject(false);
    }
  }, [activeProjectId, handleOpenFolder, pushToast]);

  // Local iOS build finished: the backend copied the IPA to build\local.
  useEffect(() => {
    let active = true;
    let unlisten: (() => void) | undefined;
    onLocalBuildArtifact((event) => {
      if (!active) return;
      pushToast({
        kind: "success",
        title: "iOS build finished",
        message: `IPA copied to ${event.outputDir}.`,
        actionLabel: "Open folder",
        onAction: () => {
          if (event.projectId) void handleOpenFolder(event.projectId);
        },
      });
      void refreshRunHistory();
    })
      .then((fn) => {
        if (active) unlisten = fn;
        else fn();
      })
      .catch(() => {
        // Ignore outside Tauri runtime
      });
    return () => {
      active = false;
      unlisten?.();
    };
  }, [handleOpenFolder, pushToast, refreshRunHistory]);

  const handleSaveGithubToken = useCallback(async (token: string) => {
    const status = await saveGithubToken(token);
    setGithubAuth(status);
    pushToast({
      kind: "success",
      title: "GitHub token saved",
      message: status.login ? `Signed in as ${status.login}.` : "Token stored in Windows Credential Manager.",
    });
    await handleRecheckOne("github_token");
  }, [handleRecheckOne, pushToast]);

  const handleDeleteGithubToken = useCallback(async () => {
    await deleteGithubToken();
    setGithubAuth({ authenticated: false, login: null, id: null, avatarUrl: null });
    await handleRecheckOne("github_token");
  }, [handleRecheckOne]);

  const handleLinkRepo = useCallback(
    async (slug: string) => {
      if (!activeProjectId) return;
      const linked = await linkProjectRepo(activeProjectId, slug);
      setProjects((prev) =>
        prev.map((p) =>
          p.id === activeProjectId ? { ...p, githubRepo: linked } : p
        )
      );
    },
    [activeProjectId]
  );

  const handleCreateRepo = useCallback(
    async (name: string, isPrivate: boolean) => {
      if (!activeProjectId) return;
      const fullName = await createGithubRepo(activeProjectId, name, isPrivate);
      setProjects((prev) =>
        prev.map((p) =>
          p.id === activeProjectId ? { ...p, githubRepo: fullName } : p
        )
      );
    },
    [activeProjectId]
  );

  const handleStartCloudBuild = useCallback(async () => {
    if (!activeProjectId) return;
    cloudCancelRequestedRef.current = false;
    cloudGithubRunIdRef.current = null;
    setCloudBuilding(true);
    setCloudArtifact(null);
    setCloudError(null);
    pushToast({
      kind: "info",
      title: "Build started",
      message: "Cloud Mac build started. This can take several minutes.",
    });
    setCloudStatusMsg("Injecting wswift-ios.yml and pushing to GitHub...");
    const historyId = newLocalId("cloud");
    const startedAtMs = Date.now();
    let lastHtmlUrl: string | null = null;
    let lastSteps: CloudRunStatus["steps"] = [];
    const activeProjectForBuild =
      projects.find((p) => p.id === activeProjectId) ?? null;
    warnIfProjectInOneDrive(activeProjectForBuild);
    const projectName = activeProjectForBuild?.name ?? "project";
    try {
      await recordRunStart({
        id: historyId,
        projectId: activeProjectId,
        kind: "cloud",
        label: `Cloud Mac build — ${projectName}`,
      }).catch(() => {});
    } catch {
      // History recording is best-effort outside the Tauri runtime.
    }
    try {
      const branch = await injectWorkflowAndPush(activeProjectId);
      if (cloudCancelRequestedRef.current) {
        await finishRunHistory({
          id: historyId,
          status: "cancelled",
          exitCode: null,
          url: null,
          logText: cloudRunSummary({
            projectName,
            status: "cancelled",
            startedAtMs,
          }),
        }).catch(() => {});
        setCloudStatusMsg("Cloud build cancelled before dispatch.");
        pushToast({
          kind: "info",
          title: "Build cancelled",
          message: "Cancelled before the workflow was dispatched to GitHub.",
        });
        return;
      }
      setCloudStatusMsg(`Dispatching macos-latest workflow on ${branch}...`);
      const runId = await dispatchCloudBuild(activeProjectId, branch);
      cloudGithubRunIdRef.current = runId;

      let delayMs = 5000;
      for (let attempt = 0; attempt < 120; attempt += 1) {
        if (cloudCancelRequestedRef.current) {
          await finishRunHistory({
            id: historyId,
            status: "cancelled",
            exitCode: null,
            url: lastHtmlUrl,
            logText: cloudRunSummary({
              projectName,
              status: "cancelled",
              startedAtMs,
              htmlUrl: lastHtmlUrl,
              steps: lastSteps,
            }),
          }).catch(() => {});
          setCloudStatusMsg(
            "Cloud build cancelled. Stopped watching this run locally; check GitHub for its final state."
          );
          void notifyIfUnfocused(
            "cancelled",
            "Stopped watching this run. Check GitHub for its final state."
          );
          pushToast({
            kind: "info",
            title: "Build cancelled",
            message: "Stopped watching this run. Check GitHub for its final state.",
          });
          return;
        }
        const status = await pollCloudRun(activeProjectId, runId);
        if (status.htmlUrl) lastHtmlUrl = status.htmlUrl;
        lastSteps = status.steps;
        setCloudRun(status);
        setProjects((prev) =>
          prev.map((p) =>
            p.id === activeProjectId
              ? {
                  ...p,
                  lastCloudRunId: runId,
                  lastCloudStatus: status.conclusion ?? status.status,
                  lastCloudMinutes: status.estimatedMacosMinutes,
                }
              : p
          )
        );
        if (status.status === "completed") {
          if (status.conclusion === "success") {
            setCloudStatusMsg("Downloading artifact to <project>/build/...");
            const downloaded = await downloadCloudArtifact(activeProjectId, runId);
            setCloudArtifact(downloaded);
            setLastSuccessfulCloudRunId(runId);
            await finishRunHistory({
              id: historyId,
              status: "success",
              exitCode: 0,
              url: status.htmlUrl || null,
              logText: cloudRunSummary({
                projectName,
                status: "success",
                startedAtMs,
                htmlUrl: status.htmlUrl || null,
                steps: status.steps,
                artifact: downloaded,
              }),
            }).catch(() => {});
            setCloudStatusMsg("Unsigned IPA ready in build/ folder.");
            void notifyIfUnfocused(
              "success",
              `Unsigned IPA ready in ${downloaded.outputDir}`
            );
            pushToast({
              kind: "success",
              title: "Build succeeded",
              message: `Unsigned IPA ready in ${downloaded.outputDir}. Free Apple ID builds expire after 7 days.`,
              actionLabel: "Open folder",
              onAction: () => void handleOpenFolder(activeProjectId),
            });
          } else {
            const failedMsg = `Cloud build finished with status: ${status.conclusion ?? "failed"}.`;
            setCloudStatusMsg(null);
            setCloudError({
              code: "CLOUD_BUILD_FAILED",
              message: failedMsg,
              raw: status.htmlUrl ? `GitHub run: ${status.htmlUrl}` : null,
              steps: [],
            });
            await finishRunHistory({
              id: historyId,
              status: "failed",
              exitCode: null,
              url: status.htmlUrl || null,
              logText: cloudRunSummary({
                projectName,
                status: "failed",
                startedAtMs,
                htmlUrl: status.htmlUrl || null,
                steps: status.steps,
                errorText: failedMsg,
              }),
            }).catch(() => {});
            appendLogRun("Cloud Mac build failed", failedMsg, {
              historyStatus: "failed",
              exitCode: null,
            });
            void notifyIfUnfocused("failed", failedMsg);
            pushToast({ kind: "error", title: "Build failed", message: failedMsg });
            setLogsOpen(true);
          }
          break;
        }
        setCloudStatusMsg(`Run #${runId}: ${status.status}...`);
        await new Promise((resolve) => window.setTimeout(resolve, delayMs));
        delayMs = Math.min(15000, Math.round(delayMs * 1.15));
      }
    } catch (err) {
      const detail = formatAppError(err, "Cloud Mac build failed.");
      setCloudError(
        isAppError(err)
          ? err
          : {
              code: "UNKNOWN",
              message: "Cloud Mac build failed.",
              raw: detail,
              steps: [],
            }
      );
      setCloudStatusMsg(null);
      await finishRunHistory({
        id: historyId,
        status: "failed",
        exitCode: null,
        url: lastHtmlUrl,
        logText: cloudRunSummary({
          projectName,
          status: "failed",
          startedAtMs,
          htmlUrl: lastHtmlUrl,
          steps: lastSteps,
          errorText: detail,
        }),
      }).catch(() => {});
      appendLogRun("Cloud Mac build failed", detail, {
        historyStatus: "failed",
        exitCode: null,
      });
      void notifyIfUnfocused("failed", detail.split("\n")[0] ?? detail);
      pushToast({ kind: "error", title: "Build failed", message: detail });
      setLogsOpen(true);
    } finally {
      setCloudBuilding(false);
      void refreshRunHistory();
    }
  }, [
    activeProjectId,
    appendLogRun,
    handleOpenFolder,
    pushToast,
    projects,
    refreshRunHistory,
    warnIfProjectInOneDrive,
  ]);

  const handleCancelCloudBuild = useCallback(async () => {
    cloudCancelRequestedRef.current = true;
    setCloudStatusMsg("Cancelling build...");
    const ghRunId = cloudGithubRunIdRef.current;
    if (ghRunId !== null && activeProjectId) {
      try {
        await cancelCloudBuild(activeProjectId, ghRunId);
      } catch (err) {
        pushToast({
          kind: "error",
          title: "Cancel request failed",
          message: formatAppError(err, "Could not cancel the GitHub run."),
        });
      }
    }
    // The polling loop observes the flag, records history as 'cancelled',
    // updates the status message, and stops via its finally block.
  }, [activeProjectId, pushToast]);

  const handleDownloadAgain = useCallback(async () => {
    if (!activeProjectId) return;
    const project = projects.find((p) => p.id === activeProjectId);
    const runId =
      lastSuccessfulCloudRunId ??
      (project?.lastCloudStatus === "success" ? project.lastCloudRunId : null);
    if (runId === null || runId === undefined) return;
    try {
      const downloaded = await downloadCloudArtifact(activeProjectId, runId);
      setCloudArtifact(downloaded);
      pushToast({
        kind: "success",
        title: "Build succeeded",
        message: `Unsigned IPA re-downloaded to ${downloaded.outputDir}.`,
        actionLabel: "Open folder",
        onAction: () => void handleOpenFolder(activeProjectId),
      });
    } catch (err) {
      setCloudError(
        isAppError(err)
          ? err
          : {
              code: "UNKNOWN",
              message: "Could not download the artifact again.",
              raw: err instanceof Error ? err.message : String(err),
              steps: [],
            }
      );
      pushToast({
        kind: "error",
        title: "Download failed",
        message: formatAppError(err, "Could not download the artifact again."),
      });
    }
  }, [activeProjectId, handleOpenFolder, lastSuccessfulCloudRunId, projects, pushToast]);

  const handleLocalIosBuild = useCallback(() => {
    if (!activeProjectId) return;
    warnIfProjectInOneDrive(
      projects.find((p) => p.id === activeProjectId) ?? null
    );
    setLogsOpen(true);
    void startRun({
      kind: { kind: "XtoolBuild", projectId: activeProjectId },
      projectId: activeProjectId,
      historyKind: "build",
    });
  }, [activeProjectId, projects, startRun, warnIfProjectInOneDrive]);

  const handleWindowsBuild = useCallback(() => {
    if (!activeProjectId) return;
    setLogsOpen(true);
    void startRun({
      kind: { kind: "SwiftBuild", projectId: activeProjectId },
      projectId: activeProjectId,
      historyKind: "run",
    });
  }, [activeProjectId, startRun]);

  const handleWindowsRun = useCallback(() => {
    if (!activeProjectId) return;
    setLogsOpen(true);
    void startRun({
      kind: { kind: "SwiftRun", projectId: activeProjectId },
      projectId: activeProjectId,
      historyKind: "run",
    });
  }, [activeProjectId, startRun]);

  const handleCancelPreview = useCallback(() => {
    previewCancelRef.current = true;
    setPreviewStatusMsg("Cancelling preview...");
    const runId = previewRunIdRef.current;
    if (runId !== null && activeProjectId) {
      void cancelCloudBuild(activeProjectId, runId).catch((err) => {
        pushToast({
          kind: "error",
          title: "Cancel request failed",
          message: formatAppError(err, "Could not cancel the GitHub run."),
        });
      });
    }
  }, [activeProjectId, pushToast]);

  const handleStartCloudPreview = useCallback(async () => {
    if (!activeProjectId) return;
    previewCancelRef.current = false;
    previewRunIdRef.current = null;
    setPreviewBuilding(true);
    setPreviewError(null);
    setPreviewArtifact(null);
    warnIfProjectInOneDrive(
      projects.find((p) => p.id === activeProjectId) ?? null
    );
    pushToast({
      kind: "info",
      title: "Preview started",
      message:
        "Recording the simulator on a macOS runner. Private repos: 10x macOS minutes.",
    });
    setPreviewStatusMsg("Injecting wswift-preview.yml and pushing to GitHub...");
    const historyId = newLocalId("preview");
    const startedAtMs = Date.now();
    const projectName =
      projects.find((p) => p.id === activeProjectId)?.name ?? "project";
    try {
      await recordRunStart({
        id: historyId,
        projectId: activeProjectId,
        kind: "preview",
        label: `Cloud preview — ${projectName}`,
      }).catch(() => {});
    } catch {
      // History recording is best-effort outside the Tauri runtime.
    }

    let lastHtmlUrl: string | null = null;
    let lastSteps: CloudRunStatus["steps"] = [];
    try {
      const branch = await injectPreviewWorkflowAndPush(activeProjectId);
      setPreviewStatusMsg(`Dispatching WSwift Cloud Preview on ${branch}...`);
      const runId = await dispatchPreviewBuild(activeProjectId, branch);
      previewRunIdRef.current = runId;

      let delayMs = 5000;
      for (let attempt = 0; attempt < 120; attempt += 1) {
        if (previewCancelRef.current) {
          await finishRunHistory({
            id: historyId,
            status: "cancelled",
            exitCode: null,
            url: lastHtmlUrl,
            logText: cloudRunSummary({
              projectName,
              status: "cancelled",
              startedAtMs,
              htmlUrl: lastHtmlUrl,
              steps: lastSteps,
            }),
          }).catch(() => {});
          setPreviewStatusMsg("Preview cancelled. Check GitHub for its final state.");
          return;
        }
        const status = await pollPreviewRun(activeProjectId, runId);
        if (status.htmlUrl) lastHtmlUrl = status.htmlUrl;
        lastSteps = status.steps;
        setPreviewRun(status);
        if (status.status === "completed") {
          if (status.conclusion === "success") {
            setPreviewStatusMsg("Downloading preview artifacts...");
            const downloaded = await downloadPreviewArtifact(
              activeProjectId,
              runId,
              status.headSha,
              status.createdAt,
              status.htmlUrl || null
            );
            setPreviewArtifact(downloaded);
            listPreviewHistory(activeProjectId)
              .then(setPreviewHistory)
              .catch(() => {});
            setPreviewStatusMsg("Preview ready.");
            await finishRunHistory({
              id: historyId,
              status: "success",
              exitCode: 0,
              url: status.htmlUrl || null,
              logText: cloudRunSummary({
                projectName,
                status: "success",
                startedAtMs,
                htmlUrl: status.htmlUrl || null,
                steps: status.steps,
              }),
            }).catch(() => {});
            pushToast({
              kind: "success",
              title: "Preview ready",
              message: `Screenshots saved to ${downloaded.outputDir}.`,
              actionLabel: "View preview",
              onAction: () => setActivePage("preview"),
            });
            void notifyIfUnfocused("success", "Cloud preview is ready");
          } else {
            const failedMsg = `Cloud preview finished with status: ${status.conclusion ?? "failed"}.`;
            setPreviewError({
              code: "PREVIEW_FAILED",
              message: failedMsg,
              raw: status.htmlUrl ? `GitHub run: ${status.htmlUrl}` : null,
              steps: [],
            });
            await finishRunHistory({
              id: historyId,
              status: "failed",
              exitCode: null,
              url: status.htmlUrl || null,
              logText: cloudRunSummary({
                projectName,
                status: "failed",
                startedAtMs,
                htmlUrl: status.htmlUrl || null,
                steps: status.steps,
                errorText: failedMsg,
              }),
            }).catch(() => {});
            pushToast({ kind: "error", title: "Preview failed", message: failedMsg });
            void notifyIfUnfocused("failed", failedMsg);
          }
          break;
        }
        setPreviewStatusMsg(`Run #${runId}: ${status.status}...`);
        await new Promise((resolve) => window.setTimeout(resolve, delayMs));
        delayMs = Math.min(15000, Math.round(delayMs * 1.15));
      }
    } catch (err) {
      const detail = formatAppError(err, "Cloud preview failed.");
      setPreviewError(
        isAppError(err)
          ? err
          : {
              code: "UNKNOWN",
              message: "Cloud preview failed.",
              raw: detail,
              steps: [],
            }
      );
      setPreviewStatusMsg(null);
      await finishRunHistory({
        id: historyId,
        status: "failed",
        exitCode: null,
        url: lastHtmlUrl,
        logText: cloudRunSummary({
          projectName,
          status: "failed",
          startedAtMs,
          htmlUrl: lastHtmlUrl,
          steps: lastSteps,
          errorText: detail,
        }),
      }).catch(() => {});
      pushToast({ kind: "error", title: "Preview failed", message: detail });
      void notifyIfUnfocused("failed", detail.split("\n")[0] ?? detail);
    } finally {
      setPreviewBuilding(false);
      previewRunIdRef.current = null;
      void refreshRunHistory();
    }
  }, [
    activeProjectId,
    projects,
    pushToast,
    refreshRunHistory,
    warnIfProjectInOneDrive,
    notifyIfUnfocused,
  ]);

  const handleOpenWizard = useCallback((initialStep = 0) => {
    setWizardStep(initialStep);
    setWizardOpen(true);
  }, []);

  const handleFinishWizard = useCallback(() => {
    setWizardOpen(false);
    void handleSaveAppSetting("wizard_completed", "true").catch(() => {});
  }, [handleSaveAppSetting]);

  const handleDismissSetupBanner = useCallback(() => {
    setAppSettings((prev) => ({ ...prev, setupBannerDismissed: true }));
    void handleSaveAppSetting("setup_banner_dismissed", "true").catch(() => {});
  }, [handleSaveAppSetting]);

  const handleOpenPalette = useCallback(() => {
    setPaletteOpen((prev) => !prev);
  }, []);

  const handleToggleLogs = useCallback(() => {
    setLogsOpen((prev) => !prev);
  }, []);

  const handleToggleSidebar = useCallback(() => {
    setSidebarOpen((prev) => !prev);
  }, []);

  const handleTestRun = useCallback(() => {
    // Dev-only diagnostic; eliminated from production bundles (and the
    // Rust DevPing kind only exists in debug builds).
    if (import.meta.env.DEV) {
      void handleRunCommand({ kind: "DevPing" });
    }
  }, [handleRunCommand]);

  useShortcuts({
    onCommandPalette: handleOpenPalette,
    onToggleLogs: handleToggleLogs,
    onToggleSidebar: handleToggleSidebar,
    onHelpKey: () => setShortcutsOpen(true),
  });

  const activeProject =
    activeProjectId === null
      ? null
      : projects.find((p) => p.id === activeProjectId) ?? null;

  const lastSuccessRunId =
    lastSuccessfulCloudRunId ??
    (activeProject?.lastCloudStatus === "success" && activeProject.lastCloudRunId
      ? activeProject.lastCloudRunId
      : null);

  const combinedError = doctorError ?? runError?.message ?? null;

  const localBuildAvailability = localIosBuildAvailability(
    checks,
    activeProject !== null
  );
  const windowsSwift = windowsSwiftAvailability(checks, activeProject !== null);
  const previewAvailability = cloudPreviewAvailability(
    activeProject !== null,
    githubAuth.authenticated,
    Boolean(activeProject?.githubRepo)
  );

  const requiredFailures = checks.filter(
    (c) => !OPTIONAL_CHECK_IDS.has(c.id) && c.status !== "ok"
  ).length;
  const showSetupBanner = shouldShowSetupBanner({
    settingsLoaded,
    checksLoaded: checks.length > 0,
    requiredFailures,
    wizardCompleted: appSettings.wizardCompleted,
    setupBannerDismissed: appSettings.setupBannerDismissed,
  });

  const paletteCommands: PaletteCommand[] = [
    { id: "go-dashboard", label: "Go to Dashboard", group: "Go to page", keywords: "doctor home", run: () => setActivePage("dashboard") },
    { id: "go-projects", label: "Go to Projects", group: "Go to page", keywords: "swiftpm folders", run: () => setActivePage("projects") },
    { id: "go-build", label: "Go to Build History", group: "Go to page", keywords: "history runs log", run: () => setActivePage("build") },
    { id: "go-devices", label: "Go to Devices", group: "Go to page", keywords: "iphone usbipd usb", run: () => setActivePage("devices") },
    { id: "go-cloud", label: "Go to Cloud", group: "Go to page", keywords: "github actions mac build", run: () => setActivePage("cloud") },
    { id: "go-editor", label: "Go to Quick Editor", group: "Go to page", keywords: "code monaco swift file", run: () => setActivePage("editor") },
    { id: "go-settings", label: "Go to Settings", group: "Go to page", keywords: "preferences wsl editor appearance", run: () => setActivePage("settings") },
    {
      id: "build-cloud",
      label: "Build on Cloud Mac",
      group: "Actions",
      keywords: "github actions macos ipa",
      disabled: !activeProject || !githubAuth.authenticated || !activeProject.githubRepo,
      hint: !activeProject
        ? "Select a project first"
        : !githubAuth.authenticated
          ? "Save a GitHub token on the Cloud page first"
          : "Link a GitHub repo on the Cloud page first",
      run: () => {
        setActivePage("cloud");
        void handleStartCloudBuild();
      },
    },
    {
      id: "build-local-ios",
      label: "Build iOS app locally",
      group: "Actions",
      keywords: "xtool wsl ipa iphoneos offline",
      disabled: !localBuildAvailability.enabled,
      hint: localBuildAvailability.reason ?? undefined,
      run: handleLocalIosBuild,
    },
    {
      id: "preview-cloud",
      label: "Preview in cloud",
      group: "Actions",
      keywords: "screenshot simulator macos video record",
      disabled: !previewAvailability.enabled || previewBuilding,
      hint: previewBuilding
        ? "A preview is already running"
        : (previewAvailability.reason ?? undefined),
      run: () => {
        setActivePage("preview");
        void handleStartCloudPreview();
      },
    },
    {
      id: "recheck-doctor",
      label: "Re-check Doctor",
      group: "Actions",
      keywords: "environment checks refresh diagnostics",
      run: () => void handleRecheckAll(),
    },
    {
      id: "open-wizard",
      label: "Open Setup Wizard",
      group: "Actions",
      keywords: "install ubuntu swift xtool setup first run",
      run: () => handleOpenWizard(0),
    },
    {
      id: "open-vscode",
      label: "Open in VS Code",
      group: "Actions",
      keywords: "editor external",
      disabled: !activeProject,
      hint: "Select a project first",
      run: () => activeProject && void handleOpenVsCode(activeProject.id),
    },
    {
      id: "open-folder",
      label: "Open project folder",
      group: "Actions",
      keywords: "explorer files finder",
      disabled: !activeProject,
      hint: "Select a project first",
      run: () => activeProject && void handleOpenFolder(activeProject.id),
    },
    {
      id: "open-editor",
      label: "Open quick editor",
      group: "Actions",
      keywords: "monaco edit swift ctrl s",
      shortcut: "Ctrl+S",
      disabled: !activeProject,
      hint: "Select a project first",
      run: () => setActivePage("editor"),
    },
    {
      id: "toggle-logs",
      label: "Toggle logs drawer",
      group: "View",
      keywords: "terminal output console",
      shortcut: "Ctrl+`",
      run: handleToggleLogs,
    },
    {
      id: "toggle-sidebar",
      label: "Toggle status sidebar",
      group: "View",
      keywords: "right panel iphone cloud wsl cards",
      shortcut: "Ctrl+B",
      run: handleToggleSidebar,
    },
    {
      id: "sign-out-github",
      label: "Sign out of GitHub",
      group: "Actions",
      keywords: "token logout disconnect credential",
      disabled: !githubAuth.authenticated,
      hint: "Not signed in to GitHub",
      run: () => void handleDeleteGithubToken(),
    },
    ...projects.slice(0, 5).map((project) => ({
      id: `switch-project-${project.id}`,
      label: `Switch to ${project.name}`,
      group: "Recent projects",
      keywords: `${project.kind} ${project.path}`,
      hint: project.id === activeProjectId ? "Active" : undefined,
      run: () => void handleSetActiveProject(project.id),
    })),
  ];

  return (
    <div
      data-reduce-motion={appSettings.reduceMotion ? "true" : undefined}
      className="flex h-screen w-screen flex-col overflow-hidden bg-[var(--color-bg)] text-[var(--color-text)]"
    >
      <Titlebar onOpenPalette={handleOpenPalette} />

      <div className="flex min-h-0 flex-1 overflow-hidden">
        <Rail activePage={activePage} onSelectPage={setActivePage} />

        <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
          <main className="min-h-0 flex-1 overflow-auto p-6">
            {oneDrivePrompt && (
              <div className="mb-5 flex items-start gap-2">
                <div className="min-w-0 flex-1">
                  <ErrorPanel
                    error={oneDrivePrompt}
                    action={{
                      label: "Move project",
                      onClick: () => void handleMoveProject(),
                      busy: movingProject,
                    }}
                  />
                </div>
                <button
                  type="button"
                  onClick={() => setOneDrivePrompt(null)}
                  aria-label="Dismiss OneDrive warning"
                  className="rounded p-1 text-[var(--color-muted)] hover:bg-white/10 hover:text-[var(--color-text)]"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            )}

            {showSetupBanner && (
              <div
                role="status"
                className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-card)] border border-[var(--color-amber)]/40 bg-[var(--color-amber)]/10 px-4 py-3"
              >
                <span className="flex min-w-0 items-center gap-2 text-xs text-[var(--color-text)]">
                  <Wand2
                    className="h-4 w-4 shrink-0 text-[var(--color-amber)]"
                    aria-hidden="true"
                  />
                  <span>
                    <strong>Finish setup</strong> — {requiredFailures}{" "}
                    {requiredFailures === 1 ? "required check is" : "required checks are"}{" "}
                    still failing. The Setup Wizard walks you through them.
                  </span>
                </span>
                <span className="flex shrink-0 items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleOpenWizard(0)}
                    className="rounded-[var(--radius-button)] bg-[var(--color-amber)] px-3 py-1.5 text-xs font-semibold text-[#0B0D11] hover:bg-[var(--color-orange)]"
                  >
                    Finish setup
                  </button>
                  <button
                    type="button"
                    onClick={handleDismissSetupBanner}
                    aria-label="Dismiss finish setup banner"
                    className="rounded p-1 text-[var(--color-muted)] hover:bg-white/10 hover:text-[var(--color-text)]"
                  >
                    <X className="h-4 w-4" aria-hidden="true" />
                  </button>
                </span>
              </div>
            )}

            {activePage === "dashboard" && (
              <DoctorDashboard
                checks={checks}
                targetDistro={targetDistro}
                loadingIds={loadingIds}
                isCheckingAll={isCheckingAll}
                isStartingRun={isStarting}
                errorMessage={combinedError}
                projects={projects}
                activeProject={activeProject}
                recentActivity={recentActivity}
                onSelectProject={(id) => void handleSetActiveProject(id)}
                onOpenVsCode={(id) => void handleOpenVsCode(id)}
                onOpenFolder={(id) => void handleOpenFolder(id)}
                onOpenEditor={() => setActivePage("editor")}
                onOpenCloudBuild={() => setActivePage("cloud")}
                onBuildLocalIos={handleLocalIosBuild}
                localBuildEnabled={localBuildAvailability.enabled}
                localBuildReason={localBuildAvailability.reason}
                onRunWindows={handleWindowsRun}
                onBuildWindows={handleWindowsBuild}
                windowsSwiftEnabled={windowsSwift.enabled}
                windowsSwiftReason={windowsSwift.reason}
                onPreviewCloud={() => {
                  setActivePage("preview");
                  void handleStartCloudPreview();
                }}
                previewEnabled={previewAvailability.enabled}
                previewReason={previewAvailability.reason}
                previewBuilding={previewBuilding}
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
            )}

            {activePage === "projects" && (
              <ProjectsPage
                projects={projects}
                defaultParentDir={appSettings.defaultParentDir}
                activeProjectId={activeProjectId}
                targetDistro={targetDistro}
                onAddProject={handleAddProject}
                onCreateProject={handleCreateProject}
                onSetActive={handleSetActiveProject}
                onRemoveProject={handleRemoveProject}
                onOpenVsCode={handleOpenVsCode}
                onOpenFolder={handleOpenFolder}
                onOpenEditor={(id) => {
                  void handleSetActiveProject(id);
                  setActivePage("editor");
                }}
              />
            )}

            {activePage === "editor" && (
              <Suspense
                fallback={
                  <div className="flex h-full items-center justify-center text-xs text-[var(--color-muted)]">
                    <Loader2 className="mr-2 h-4 w-4 animate-spin text-[var(--color-amber)]" />
                    Loading Monaco editor...
                  </div>
                }
              >
                <QuickEditor
                  project={activeProject}
                  fontSize={appSettings.editorFontSize}
                  wordWrap={appSettings.editorWordWrap}
                  openRequest={editorTarget}
                />
              </Suspense>
            )}

            {activePage === "build" && (
              <BuildPage
                entries={runHistory}
                projects={projects}
                onOpenLogs={handleOpenHistoryLogs}
                onOpenUrl={(url) => void handleOpenUrl(url)}
                onRefresh={() => void refreshRunHistory()}
                onBuildLocalIos={handleLocalIosBuild}
                localBuildEnabled={localBuildAvailability.enabled}
                localBuildReason={localBuildAvailability.reason}
                onPreviewCloud={() => {
                  setActivePage("preview");
                  void handleStartCloudPreview();
                }}
                previewEnabled={previewAvailability.enabled}
                previewReason={previewAvailability.reason}
                previewBuilding={previewBuilding}
              />
            )}
            {activePage === "preview" && (
              <PreviewPage
                project={activeProject}
                auth={githubAuth}
                building={previewBuilding}
                run={previewRun}
                artifact={previewArtifact}
                error={previewError}
                statusMessage={previewStatusMsg}
                canPreview={previewAvailability.enabled && !previewBuilding}
                disabledReason={previewAvailability.reason}
                history={previewHistory}
                onSelectPreview={(entry) => setPreviewArtifact(entry)}
                onStartPreview={() => void handleStartCloudPreview()}
                onCancelPreview={handleCancelPreview}
                onOpenFolder={(id) => void handleOpenFolder(id)}
                onOpenUrl={(url) => void handleOpenUrl(url)}
              />
            )}
            {activePage === "devices" && (
              <DevicesPage
                devices={usbipDevices}
                loading={usbipLoading}
                error={usbipError}
                usbmuxdOk={
                  checks.find((c) => c.id.toLowerCase().includes("usbmuxd"))?.status ===
                  "ok"
                }
                onRefresh={() => void refreshUsbip()}
                onBindDevice={(busid) => setBindBusidPrompt(busid)}
                onAttachDevice={(busid) => void handleAttachDevice(busid)}
                onOpenDoctor={() => setActivePage("dashboard")}
                onOpenWizardUsbipd={() => handleOpenWizard(2)}
              />
            )}
            {activePage === "cloud" && (
              <CloudPage
                project={activeProject}
                auth={githubAuth}
                cloudRun={cloudRun}
                artifact={cloudArtifact}
                isBuilding={cloudBuilding}
                statusMessage={cloudStatusMsg}
                buildError={cloudError}
                lastSuccessRunId={lastSuccessRunId}
                onDownloadAgain={handleDownloadAgain}
                onCancelBuild={() => void handleCancelCloudBuild()}
                onSaveToken={handleSaveGithubToken}
                onDeleteToken={handleDeleteGithubToken}
                onGithubSignedIn={(status) => {
                  setGithubAuth(status);
                  void handleRecheckOne("github_token");
                }}
                onLinkRepo={handleLinkRepo}
                onCreateRepo={handleCreateRepo}
                onStartCloudBuild={handleStartCloudBuild}
                onOpenFolder={(id) => void handleOpenFolder(id)}
                onOpenUrl={(url) => void handleOpenUrl(url)}
              />
            )}
            {activePage === "settings" && (
              <SettingsPage
                settings={appSettings}
                auth={githubAuth}
                onSaveDistro={handleSaveDistro}
                onSaveUser={handleSaveWslUser}
                onSaveSetting={handleSaveAppSetting}
                onSignOutGithub={handleDeleteGithubToken}
              />
            )}
          </main>

          <Suspense
            fallback={
              <div className="h-8 shrink-0 border-t border-[var(--color-border)] bg-[var(--color-bg)] px-3 text-xs leading-8 text-[var(--color-muted)]">
                Loading logs...
              </div>
            }
          >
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
              onOpenProblem={(problem) => {
                setEditorTarget({ path: problem.file, line: problem.line });
                setActivePage("editor");
              }}
            />
          </Suspense>
        </div>

        {sidebarOpen && (
          <Sidebar
            targetDistro={targetDistro}
            targetUser={targetUser}
            activeProject={activeProject}
            usbipDevices={usbipDevices}
            usbipLoading={usbipLoading}
            usbipError={usbipError}
            onRefreshUsbip={() => void refreshUsbip()}
            onBindDevice={(busid) => setBindBusidPrompt(busid)}
            onAttachDevice={(busid) => void handleAttachDevice(busid)}
            cloudBuilding={cloudBuilding}
            onBuildCloud={() => setActivePage("cloud")}
            onBuildLocalIos={handleLocalIosBuild}
            localBuildEnabled={localBuildAvailability.enabled}
            localBuildReason={localBuildAvailability.reason}
            onOpenFolderActive={() =>
              activeProject && void handleOpenFolder(activeProject.id)
            }
            onOpenVsCodeActive={() =>
              activeProject && void handleOpenVsCode(activeProject.id)
            }
            onRecheckDoctor={() => void handleRecheckAll()}
          />
        )}
      </div>

      <CommandPalette
        open={paletteOpen}
        commands={paletteCommands}
        onClose={() => setPaletteOpen(false)}
      />

      <ShortcutsHelp open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />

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
        onFinish={handleFinishWizard}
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
                    kind: { kind: "UsbipdBind", busid },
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

      <Toasts toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}
