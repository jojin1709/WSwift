import { useEffect, useRef, useState } from "react";
import {
  X,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  FolderOpen,
  Terminal,
  ShieldAlert,
  Info,
  RefreshCw,
  UserPlus,
  Loader2,
  CheckCircle2,
  AlertCircle,
} from "lucide-react";
import {
  isAppError,
  type AppError,
  type StartRunRequest,
  type UsbipDevice,
} from "@/lib/tauri";
import { ErrorPanel } from "@/components/ErrorPanel";
import { shouldShowErrorPanel, type RunRecord } from "@/hooks/useRun";

interface SetupWizardProps {
  open: boolean;
  initialStep: number;
  targetDistro: string | null;
  targetUser: string | null;
  usbipDevices: UsbipDevice[];
  usbipLoading: boolean;
  isStartingRun: boolean;
  activeRun: RunRecord | null;
  onClose: () => void;
  /** Called when the user clicks Done on the last step (wizard completed). */
  onFinish?: () => void;
  onRunCommand: (request: StartRunRequest) => Promise<void>;
  onOpenUrl: (url: string) => Promise<void>;
  onSelectXip: () => Promise<void>;
  onCancelRun: (runId: string) => void;
  onCreateWslUser: (username: string) => Promise<string>;
  onRefreshUsbip: () => void;
  onBindDevice: (busid: string) => void;
  onAttachDevice: (busid: string) => void;
}

const STEPS = [
  { id: "wsl", title: "Ubuntu & User" },
  { id: "swift", title: "Swift 6.4" },
  { id: "usbipd", title: "USBIPD iPhone" },
  { id: "xtool", title: "xtool & Xcode.xip" },
] as const;

const USERNAME_RE = /^[a-z_][a-z0-9_-]{0,30}$/;

const UBUNTU_2404_SWIFT_APT_SCRIPT =
  "set -e && apt-get update && apt-get -o DPkg::Lock::Timeout=60 install -y binutils ca-certificates curl git gnupg2 jq libc6-dev libcurl4-openssl-dev libedit2 libgcc-13-dev libncurses-dev libpython3-dev libsqlite3-0 libstdc++-13-dev libxml2-dev libz3-dev pkg-config tar tzdata unzip zip zlib1g-dev";

const SWIFTLY_USER_INSTALL_SCRIPT = [
  "set -e",
  'echo "[1/3] Downloading swiftly (official Swift installer)..."',
  "TMP_DIR=$(mktemp -d)",
  'cd "$TMP_DIR"',
  'curl -fL -# "https://download.swift.org/swiftly/linux/swiftly-$(uname -m).tar.gz" -o swiftly.tar.gz',
  "tar -zxf swiftly.tar.gz",
  'echo "[2/3] Initializing swiftly..."',
  "./swiftly init --quiet-shell-followup -y",
  'ENV_LINE=\'[ -f "$HOME/.local/share/swiftly/env.sh" ] && . "$HOME/.local/share/swiftly/env.sh"\'',
  'grep -qF "swiftly/env.sh" "$HOME/.profile" 2>/dev/null || printf \'\\n%s\\n\' "$ENV_LINE" >> "$HOME/.profile"',
  'grep -qF "swiftly/env.sh" "$HOME/.bashrc" 2>/dev/null || printf \'\\n%s\\n\' "$ENV_LINE" >> "$HOME/.bashrc"',
  '. "$HOME/.local/share/swiftly/env.sh"',
  'echo "[3/3] Downloading & installing Swift 6.4 (~1 GB, please wait)..."',
  "swiftly install --use 6.4",
  "swift --version",
  'rm -rf "$TMP_DIR"',
].join(" && ");

const XTOOL_USER_INSTALL_SCRIPT = [
  "set -e",
  'echo "[1/2] Downloading xtool AppImage..."',
  'mkdir -p "$HOME/.local/bin"',
  'curl -fL -# "https://github.com/xtool-org/xtool/releases/latest/download/xtool-$(uname -m).AppImage" -o "$HOME/.local/bin/xtool.AppImage"',
  'chmod +x "$HOME/.local/bin/xtool.AppImage"',
  'echo "[2/2] Creating FUSE-free wrapper at ~/.local/bin/xtool..."',
  'printf \'#!/usr/bin/env bash\\nexec "$HOME/.local/bin/xtool.AppImage" --appimage-extract-and-run "$@"\\n\' > "$HOME/.local/bin/xtool"',
  'chmod +x "$HOME/.local/bin/xtool"',
  'PATH_LINE=\'export PATH="$HOME/.local/bin:$PATH"\'',
  'grep -qF "$PATH_LINE" "$HOME/.profile" 2>/dev/null || printf \'\\n%s\\n\' "$PATH_LINE" >> "$HOME/.profile"',
  'grep -qF "$PATH_LINE" "$HOME/.bashrc" 2>/dev/null || printf \'\\n%s\\n\' "$PATH_LINE" >> "$HOME/.bashrc"',
  'export PATH="$HOME/.local/bin:$PATH"',
  "xtool --version",
].join(" && ");

function getUsernameDisabledReason(
  targetDistro: string | null,
  rawUsername: string,
  creatingUser: boolean
): string | null {
  if (creatingUser) return "Creating Linux user...";
  if (!targetDistro) return "Install Ubuntu first";

  const trimmed = rawUsername.trim();
  if (trimmed.length === 0) return "Enter a lowercase Linux username first";
  if (/\s/.test(trimmed) || /[A-Z]/.test(trimmed)) {
    return "Username can't contain spaces or capitals";
  }
  if (trimmed.length > 31) {
    return "Username must be 31 characters or fewer";
  }
  if (!/^[a-z_]/.test(trimmed)) {
    return "Username must start with a lowercase letter or underscore";
  }
  if (!USERNAME_RE.test(trimmed)) {
    return "Use only lowercase letters, digits, underscores, and hyphens";
  }
  return null;
}

function isUacCommandLabel(label: string): boolean {
  const lower = label.toLowerCase();
  return lower.includes("winget install") || lower.includes("usbipd bind");
}

function formatElapsed(startedAt: number, now: number): string {
  const totalSec = Math.max(0, Math.floor((now - startedAt) / 1000));
  const mins = Math.floor(totalSec / 60)
    .toString()
    .padStart(2, "0");
  const secs = (totalSec % 60).toString().padStart(2, "0");
  return `${mins}:${secs}`;
}

export function SetupWizard({
  open,
  initialStep,
  targetDistro,
  targetUser,
  usbipDevices,
  usbipLoading,
  isStartingRun,
  activeRun,
  onClose,
  onFinish,
  onRunCommand,
  onOpenUrl,
  onSelectXip,
  onCancelRun,
  onCreateWslUser,
  onRefreshUsbip,
  onBindDevice,
  onAttachDevice,
}: SetupWizardProps) {
  const [step, setStep] = useState(initialStep);
  const [username, setUsername] = useState(targetUser ?? "");
  const [creatingUser, setCreatingUser] = useState(false);
  const [userError, setUserError] = useState<AppError | null>(null);
  const [userSuccess, setUserSuccess] = useState<string | null>(null);
  const [runStartedHere, setRunStartedHere] = useState(false);
  const [waitingForUac, setWaitingForUac] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  const logContainerRef = useRef<HTMLPreElement | null>(null);

  const lastLines = activeRun
    ? activeRun.chunks.flatMap((chunk) => chunk.lines).slice(-15)
    : [];

  useEffect(() => {
    if (logContainerRef.current) {
      logContainerRef.current.scrollTop = logContainerRef.current.scrollHeight;
    }
  }, [lastLines.length]);

  useEffect(() => {
    if (!activeRun || activeRun.status !== "running") {
      setWaitingForUac(false);
      return;
    }
    setNow(Date.now());
    const timer = window.setInterval(() => {
      setNow(Date.now());
    }, 1000);
    return () => window.clearInterval(timer);
  }, [activeRun]);

  if (!open) return null;

  const distroLabel = targetDistro ?? "Ubuntu-24.04";
  const usernameDisabledReason = getUsernameDisabledReason(
    targetDistro,
    username,
    creatingUser
  );
  const isRunRunning = activeRun?.status === "running";
  const showUacSpinner =
    isRunRunning && (waitingForUac || isUacCommandLabel(activeRun.label));

  const runFromWizard = async (request: StartRunRequest, needsAdmin = false) => {
    setRunStartedHere(true);
    setWaitingForUac(needsAdmin);
    await onRunCommand({ ...request, historyKind: "wizard" });
  };

  const handleCreateUser = async () => {
    const trimmed = username.trim();
    const reason = getUsernameDisabledReason(targetDistro, trimmed, false);
    if (reason) {
      setUserError({ code: "INVALID_USERNAME", message: reason, raw: null, steps: [] });
      return;
    }
    setUserError(null);
    setUserSuccess(null);
    setCreatingUser(true);
    try {
      const saved = await onCreateWslUser(trimmed);
      setUserSuccess(`Created and set default user '${saved}' in ${distroLabel}.`);
    } catch (err) {
      setUserError(
        isAppError(err)
          ? err
          : {
              code: "WSL_USER_FAILED",
              message: "Could not create Linux user in WSL.",
              raw: err instanceof Error ? err.message : String(err),
              steps: [],
            }
      );
    } finally {
      setCreatingUser(false);
    }
  };

  const stepDisabledReason = !targetDistro
    ? "Install Ubuntu first"
    : isStartingRun
      ? "Starting command..."
      : isRunRunning
        ? "A command is already running — wait for it to finish or cancel it below"
        : null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="WSwift First-Run Setup Wizard"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
    >
      <div className="glass-card flex w-full max-w-2xl flex-col overflow-hidden bg-[#0F1218]">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[var(--color-border)] px-5 py-4">
          <div>
            <h2 className="text-sm font-semibold text-[var(--color-text)]">
              First-Run Setup Wizard
            </h2>
            <p className="mt-0.5 text-xs text-[var(--color-muted)]">
              Step {step + 1} of {STEPS.length} — {STEPS[step].title}
              {targetDistro ? ` · ${targetDistro}` : ""}
              {targetUser ? ` · ${targetUser}` : ""}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close setup wizard"
            className="rounded p-1 text-[var(--color-muted)] hover:bg-[var(--color-surface-hover)] hover:text-[var(--color-text)]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Stepper pills */}
        <div className="flex gap-2 border-b border-[var(--color-border)] bg-black/20 px-5 py-3">
          {STEPS.map((s, idx) => (
            <button
              key={s.id}
              type="button"
              onClick={() => setStep(idx)}
              className={`flex-1 rounded-[var(--radius-button)] border px-2.5 py-1.5 text-left text-[11px] font-medium transition-colors duration-150 ${
                idx === step
                  ? "border-[var(--color-amber)]/50 bg-[var(--color-amber)]/12 text-[var(--color-amber)]"
                  : "border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-muted)] hover:text-[var(--color-text)]"
              }`}
            >
              <span className="font-mono opacity-70">{idx + 1}.</span> {s.title}
            </button>
          ))}
        </div>

        {/* Step body */}
        <div className="flex max-h-[70vh] flex-col gap-4 overflow-y-auto p-5 text-xs leading-relaxed text-[var(--color-muted)]">
          {/* UAC Waiting Banner */}
          {showUacSpinner && (
            <div className="flex items-center gap-2.5 rounded-[var(--radius-button)] border border-[var(--color-amber)]/40 bg-[var(--color-amber)]/10 px-3 py-2 text-xs text-[var(--color-amber)]">
              <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />
              <span>Waiting for Windows admin prompt...</span>
            </div>
          )}

          {/* Exit Status Banner */}
          {runStartedHere && activeRun && activeRun.status !== "running" && (
            <div
              role="status"
              className={`flex items-center gap-2.5 rounded-[var(--radius-button)] border px-3 py-2 text-xs ${
                activeRun.status === "exited" && activeRun.exitCode === 0
                  ? "border-[var(--color-ok)]/40 bg-[var(--color-ok)]/10 text-[var(--color-ok)]"
                  : activeRun.status === "cancelled"
                    ? "border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-muted)]"
                    : "border-[var(--color-error)]/40 bg-[var(--color-error)]/10 text-[var(--color-error)]"
              }`}
            >
              {activeRun.status === "exited" && activeRun.exitCode === 0 ? (
                <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
              ) : (
                <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
              )}
              <span>
                {activeRun.status === "cancelled"
                  ? `${activeRun.label} was cancelled.`
                  : activeRun.exitCode === 0
                    ? `${activeRun.label} finished successfully (exit code 0).`
                    : `${activeRun.label} failed (exit code ${activeRun.exitCode ?? "unknown"}).`}
              </span>
            </div>
          )}

          {/* Failed wizard run -> Error Translator "Fix it" panel */}
          {runStartedHere &&
            activeRun &&
            shouldShowErrorPanel(
              activeRun,
              activeRun.chunks.flatMap((chunk) => chunk.lines).join("\n")
            ) && (
              <ErrorPanel
                error={{
                  code: "RUN_FAILED",
                  message: `${activeRun.label} failed (exit code ${activeRun.exitCode ?? "unknown"}).`,
                  raw:
                    activeRun.chunks.flatMap((chunk) => chunk.lines).join("\n") || null,
                  steps: [],
                }}
              />
            )}

          {step === 0 && (
            <>
              <p className="text-[var(--color-text)]">
                Install <strong>Ubuntu-24.04</strong> with <code className="font-mono">--no-launch</code>, then create a passwordless local dev user so WSwift never blocks on interactive prompts.
              </p>
              <div className="flex items-start gap-2 rounded-[var(--radius-button)] border border-[var(--color-warn)]/30 bg-[var(--color-warn)]/10 p-3 text-[var(--color-text)]">
                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-[var(--color-warn)]" aria-hidden="true" />
                <span>
                  Installing Ubuntu-24.04 asks for administrator permission (UAC). Creating the Linux user runs as root inside WSL and sets <code className="font-mono">[user] default=&lt;name&gt;</code> in <code className="font-mono">/etc/wsl.conf</code>.
                </span>
              </div>
              {targetDistro ? (
                <div className="flex items-center gap-2 rounded-[var(--radius-button)] border border-[var(--color-ok)]/40 bg-[var(--color-ok)]/10 px-3 py-2 text-xs text-[var(--color-ok)]">
                  <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>
                    <strong>{targetDistro}</strong> is already installed and ready.
                  </span>
                </div>
              ) : (
                <div className="flex flex-col items-start gap-1.5">
                  <button
                    type="button"
                    disabled={isStartingRun}
                    onClick={() =>
                      void runFromWizard(
                        {
                          program: "wsl",
                          args: ["--install", "-d", "Ubuntu-24.04", "--no-launch"],
                          label: "wsl --install Ubuntu-24.04 --no-launch",
                        },
                        false
                      )
                    }
                    className="inline-flex items-center gap-1.5 rounded-[var(--radius-button)] bg-[var(--color-amber)] px-3.5 py-2 font-semibold text-[#0B0D11] hover:bg-[var(--color-orange)] disabled:opacity-60"
                  >
                    <Terminal className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Install Ubuntu-24.04</span>
                  </button>
                  {isStartingRun && (
                    <p className="text-[11px] text-[var(--color-muted)]">Starting command...</p>
                  )}
                </div>
              )}

              <div className="rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-surface)] p-3.5">
                <label
                  htmlFor="wsl-username-input"
                  className="block text-[11px] font-medium text-[var(--color-text)]"
                >
                  Linux username for {distroLabel}
                </label>
                <div className="mt-2 flex items-center gap-2">
                  <input
                    id="wsl-username-input"
                    type="text"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="e.g. jojin"
                    className="flex-1 rounded-[var(--radius-button)] border border-[var(--color-border)] bg-[var(--color-bg)] px-3 py-1.5 font-mono text-xs text-[var(--color-text)] placeholder:text-[var(--color-muted)]/60"
                  />
                  <button
                    type="button"
                    disabled={usernameDisabledReason !== null}
                    onClick={() => void handleCreateUser()}
                    className="inline-flex items-center gap-1.5 rounded-[var(--radius-button)] bg-[var(--color-amber)] px-3 py-1.5 font-semibold text-[#0B0D11] hover:bg-[var(--color-orange)] disabled:opacity-50"
                  >
                    {creatingUser ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    ) : (
                      <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    <span>Create user</span>
                  </button>
                </div>
                {usernameDisabledReason && (
                  <p className="mt-1.5 text-[11px] text-[var(--color-warn)]">
                    {usernameDisabledReason}
                  </p>
                )}
                {userError && (
                  <div className="mt-2">
                    <ErrorPanel error={userError} />
                  </div>
                )}
                {userSuccess && (
                  <p className="mt-1.5 text-[11px] text-[var(--color-ok)]">{userSuccess}</p>
                )}
              </div>
            </>
          )}

          {step === 1 && (
            <>
              <p className="text-[var(--color-text)]">
                First install the Ubuntu 24.04 apt prerequisites as <code className="font-mono">root</code>, then install <strong>Swift 6.4</strong> via <code className="font-mono">swiftly</code> as your normal Linux user (<code className="font-mono">{targetUser ?? "default"}</code>).
              </p>
              <div className="flex items-start gap-2 rounded-[var(--radius-button)] border border-[var(--color-info)]/30 bg-[var(--color-info)]/10 p-3 text-[var(--color-text)]">
                <Info className="mt-0.5 h-4 w-4 shrink-0 text-[var(--color-info)]" aria-hidden="true" />
                <span>
                  <code className="font-mono">swiftly</code>&apos;s <code className="font-mono">env.sh</code> is sourced in both <code className="font-mono">~/.profile</code> and <code className="font-mono">~/.bashrc</code> so Swift is on PATH for login and non-interactive shells.
                </span>
              </div>
              <div className="flex flex-col items-start gap-1.5">
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={stepDisabledReason !== null}
                    onClick={() =>
                      void runFromWizard({
                        program: "wsl",
                        args: [
                          "-d",
                          targetDistro ?? "",
                          "-u",
                          "root",
                          "-e",
                          "bash",
                          "-lc",
                          UBUNTU_2404_SWIFT_APT_SCRIPT,
                        ],
                        label: `apt prereqs (${targetDistro})`,
                      })
                    }
                    className="inline-flex items-center gap-1.5 rounded-[var(--radius-button)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3.5 py-2 font-medium text-[var(--color-text)] hover:bg-[var(--color-surface-hover)] disabled:opacity-50"
                  >
                    <Terminal className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>1. Install apt prerequisites (root)</span>
                  </button>
                  <button
                    type="button"
                    disabled={stepDisabledReason !== null}
                    onClick={() =>
                      void runFromWizard({
                        program: "wsl",
                        args: targetUser
                          ? [
                              "-d",
                              targetDistro ?? "",
                              "-u",
                              targetUser,
                              "-e",
                              "bash",
                              "-lc",
                              SWIFTLY_USER_INSTALL_SCRIPT,
                            ]
                          : [
                              "-d",
                              targetDistro ?? "",
                              "-e",
                              "bash",
                              "-lc",
                              SWIFTLY_USER_INSTALL_SCRIPT,
                            ],
                        label: `swiftly install 6.4 (${targetDistro})`,
                      })
                    }
                    className="inline-flex items-center gap-1.5 rounded-[var(--radius-button)] bg-[var(--color-amber)] px-3.5 py-2 font-semibold text-[#0B0D11] hover:bg-[var(--color-orange)] disabled:opacity-50"
                  >
                    <Terminal className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>2. Install Swift 6.4 (swiftly)</span>
                  </button>
                </div>
                {stepDisabledReason && (
                  <p className="text-[11px] text-[var(--color-warn)]">
                    {stepDisabledReason}
                  </p>
                )}
              </div>
            </>
          )}

          {step === 2 && (
            <>
              <p className="text-[var(--color-text)]">
                Install <code className="font-mono">usbipd-win</code> via <code className="font-mono">winget</code>, then bind and attach your iPhone (Apple vendor ID <code className="font-mono">05ac</code>) to WSL2.
              </p>
              <div className="flex items-start gap-2 rounded-[var(--radius-button)] border border-[var(--color-warn)]/30 bg-[var(--color-warn)]/10 p-3 text-[var(--color-text)]">
                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-[var(--color-warn)]" aria-hidden="true" />
                <span>
                  Installing <code className="font-mono">usbipd-win</code> and clicking <strong>Bind</strong> both require administrator permission (UAC).
                </span>
              </div>
              <div className="flex flex-col items-start gap-1.5">
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={isStartingRun}
                    onClick={() =>
                      void runFromWizard(
                        {
                          program: "winget",
                          args: ["install", "--exact", "dorssel.usbipd-win"],
                          label: "winget install usbipd-win",
                        },
                        true
                      )
                    }
                    className="inline-flex items-center gap-1.5 rounded-[var(--radius-button)] bg-[var(--color-amber)] px-3.5 py-2 font-semibold text-[#0B0D11] hover:bg-[var(--color-orange)] disabled:opacity-60"
                  >
                    <Terminal className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Install usbipd-win (winget)</span>
                  </button>
                  <button
                    type="button"
                    disabled={usbipLoading}
                    onClick={onRefreshUsbip}
                    className="inline-flex items-center gap-1.5 rounded-[var(--radius-button)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3.5 py-2 font-medium text-[var(--color-text)] hover:bg-[var(--color-surface-hover)] disabled:opacity-60"
                  >
                    <RefreshCw
                      className={`h-3.5 w-3.5 ${usbipLoading ? "animate-spin" : ""}`}
                      aria-hidden="true"
                    />
                    <span>Refresh devices</span>
                  </button>
                </div>
                {isStartingRun && (
                  <p className="text-[11px] text-[var(--color-muted)]">Starting command...</p>
                )}
              </div>

              {usbipDevices.length > 0 && (
                <div className="flex flex-col gap-2">
                  {usbipDevices.map((dev) => {
                    const attached = dev.state.toLowerCase() === "attached";
                    const shared = dev.state.toLowerCase() === "shared";
                    return (
                      <div
                        key={dev.busid}
                        className={`flex items-center justify-between gap-3 rounded-lg border px-3 py-2 ${
                          dev.isApple
                            ? "border-[var(--color-amber)]/40 bg-[var(--color-amber)]/10"
                            : "border-[var(--color-border)] bg-[var(--color-surface)]"
                        }`}
                      >
                        <div className="min-w-0">
                          <p className="truncate font-mono text-[11px] font-semibold text-[var(--color-text)]">
                            {dev.busid} · {dev.vidPid} {dev.isApple ? "(Apple)" : ""}
                          </p>
                          <p className="truncate text-[11px] text-[var(--color-muted)]">
                            {dev.device} — {dev.state}
                          </p>
                        </div>
                        <div className="flex shrink-0 items-center gap-1.5">
                          {!shared && !attached && (
                            <button
                              type="button"
                              onClick={() => onBindDevice(dev.busid)}
                              className="rounded border border-[var(--color-border)] bg-[var(--color-surface)] px-2.5 py-1 text-[11px] font-medium text-[var(--color-text)] hover:border-[var(--color-warn)]/40 hover:text-[var(--color-warn)]"
                            >
                              Bind
                            </button>
                          )}
                          {!attached && (
                            <button
                              type="button"
                              onClick={() => onAttachDevice(dev.busid)}
                              className="rounded bg-[var(--color-amber)] px-2.5 py-1 text-[11px] font-semibold text-[#0B0D11] hover:bg-[var(--color-orange)]"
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
            </>
          )}

          {step === 3 && (
            <>
              <p className="text-[var(--color-text)]">
                Install <strong>xtool</strong> from <code className="font-mono">xtool-org/xtool</code> into <code className="font-mono">~/.local/bin</code> with a FUSE-free wrapper (<code className="font-mono">--appimage-extract-and-run</code>), plus <code className="font-mono">usbmuxd</code> dependencies.
              </p>
              <div className="flex items-start gap-2 rounded-[var(--radius-button)] border border-[var(--color-info)]/30 bg-[var(--color-info)]/10 p-3 text-[var(--color-text)]">
                <Info className="mt-0.5 h-4 w-4 shrink-0 text-[var(--color-info)]" aria-hidden="true" />
                <span>
                  Free Apple ID builds expire after <strong>7 days</strong>. Do not enter Apple ID credentials in this wizard — interactive <code className="font-mono">xtool auth</code> login isn't part of setup yet.
                </span>
              </div>
              <div className="flex flex-col items-start gap-1.5">
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={stepDisabledReason !== null}
                    onClick={() =>
                      void runFromWizard({
                        program: "wsl",
                        args: [
                          "-d",
                          targetDistro ?? "",
                          "-u",
                          "root",
                          "-e",
                          "bash",
                          "-lc",
                          "apt-get update && apt-get -o DPkg::Lock::Timeout=60 install -y usbmuxd libimobiledevice-utils curl",
                        ],
                        label: `install usbmuxd (${targetDistro})`,
                      })
                    }
                    className="inline-flex items-center gap-1.5 rounded-[var(--radius-button)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3.5 py-2 font-medium text-[var(--color-text)] hover:bg-[var(--color-surface-hover)] disabled:opacity-50"
                  >
                    <Terminal className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>1. Install usbmuxd (root)</span>
                  </button>
                  <button
                    type="button"
                    disabled={stepDisabledReason !== null}
                    onClick={() =>
                      void runFromWizard({
                        program: "wsl",
                        args: targetUser
                          ? [
                              "-d",
                              targetDistro ?? "",
                              "-u",
                              targetUser,
                              "-e",
                              "bash",
                              "-lc",
                              XTOOL_USER_INSTALL_SCRIPT,
                            ]
                          : [
                              "-d",
                              targetDistro ?? "",
                              "-e",
                              "bash",
                              "-lc",
                              XTOOL_USER_INSTALL_SCRIPT,
                            ],
                        label: `install xtool (${targetDistro})`,
                      })
                    }
                    className="inline-flex items-center gap-1.5 rounded-[var(--radius-button)] bg-[var(--color-amber)] px-3.5 py-2 font-semibold text-[#0B0D11] hover:bg-[var(--color-orange)] disabled:opacity-50"
                  >
                    <Terminal className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>2. Install xtool</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void onOpenUrl("https://xcodereleases.com/")}
                    className="inline-flex items-center gap-1.5 rounded-[var(--radius-button)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3.5 py-2 font-medium text-[var(--color-text)] hover:bg-[var(--color-surface-hover)]"
                  >
                    <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Open Apple Downloads</span>
                  </button>
                  <button
                    type="button"
                    disabled={stepDisabledReason !== null}
                    onClick={() => void onSelectXip()}
                    className="inline-flex items-center gap-1.5 rounded-[var(--radius-button)] border border-[var(--color-amber)]/40 bg-[var(--color-amber)]/12 px-3.5 py-2 font-semibold text-[var(--color-amber)] hover:bg-[var(--color-amber)]/20 disabled:opacity-50"
                  >
                    <FolderOpen className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>3. Select Xcode.xip &amp; install SDK</span>
                  </button>
                </div>
                {stepDisabledReason && (
                  <p className="text-[11px] text-[var(--color-warn)]">
                    {stepDisabledReason}
                  </p>
                )}
              </div>
            </>
          )}

          {/* Live Log Panel (last 15 lines of active run) */}
          {activeRun && (
            <div className="overflow-hidden rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[#07090D]">
              <div className="flex items-center justify-between border-b border-[var(--color-border)] px-3 py-1.5 text-[11px]">
                <div className="flex items-center gap-2">
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      isRunRunning
                        ? "animate-pulse bg-[var(--color-amber)]"
                        : activeRun.status === "cancelled"
                          ? "bg-[var(--color-muted)]"
                          : activeRun.exitCode === 0
                            ? "bg-[var(--color-ok)]"
                            : "bg-[var(--color-error)]"
                    }`}
                  />
                  <span className="font-mono text-[var(--color-text)]">
                    {activeRun.label}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="font-mono text-[10px] text-[var(--color-muted)]">
                    {isRunRunning
                      ? `still running (${formatElapsed(activeRun.startedAt, now)})`
                      : "Last 15 lines"}
                  </span>
                  {isRunRunning && (
                    <button
                      type="button"
                      onClick={() => onCancelRun(activeRun.runId)}
                      className="rounded border border-[var(--color-error)]/40 bg-[var(--color-error)]/10 px-2 py-0.5 text-[10px] font-medium text-[var(--color-error)] hover:bg-[var(--color-error)]/20"
                    >
                      Cancel
                    </button>
                  )}
                </div>
              </div>
              <pre
                ref={logContainerRef}
                className="max-h-40 overflow-y-auto px-3 py-2 font-mono text-[11px] leading-snug whitespace-pre-wrap text-[var(--color-text)]/90"
              >
                {lastLines.length > 0
                  ? lastLines.join("\n")
                  : isRunRunning
                    ? "Waiting for output..."
                    : "(no output)"}
              </pre>
            </div>
          )}
        </div>

        {/* Footer navigation */}
        <div className="flex items-center justify-between border-t border-[var(--color-border)] px-5 py-3">
          <button
            type="button"
            disabled={step === 0}
            onClick={() => setStep((s) => Math.max(0, s - 1))}
            className="inline-flex items-center gap-1 rounded-[var(--radius-button)] border border-[var(--color-border)] px-3 py-1.5 text-xs font-medium text-[var(--color-text)] hover:bg-[var(--color-surface-hover)] disabled:opacity-40"
          >
            <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Back</span>
          </button>

          <button
            type="button"
            onClick={() => {
              if (step < STEPS.length - 1) setStep((s) => s + 1);
              else if (onFinish) onFinish();
              else onClose();
            }}
            className="inline-flex items-center gap-1 rounded-[var(--radius-button)] bg-[var(--color-amber)] px-3.5 py-1.5 text-xs font-semibold text-[#0B0D11] hover:bg-[var(--color-orange)]"
          >
            <span>{step < STEPS.length - 1 ? "Next" : "Done"}</span>
            {step < STEPS.length - 1 && (
              <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
