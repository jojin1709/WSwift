import { useState } from "react";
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
} from "lucide-react";
import {
  isAppError,
  type StartRunRequest,
  type UsbipDevice,
} from "@/lib/tauri";

interface SetupWizardProps {
  open: boolean;
  initialStep: number;
  targetDistro: string | null;
  targetUser: string | null;
  usbipDevices: UsbipDevice[];
  usbipLoading: boolean;
  isStartingRun: boolean;
  onClose: () => void;
  onRunCommand: (request: StartRunRequest) => Promise<void>;
  onOpenUrl: (url: string) => Promise<void>;
  onSelectXip: () => Promise<void>;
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
  "set -e && apt-get update && apt-get install -y binutils ca-certificates curl git gnupg2 jq libc6-dev libcurl4-openssl-dev libedit2 libgcc-13-dev libncurses-dev libpython3-dev libsqlite3-0 libstdc++-13-dev libxml2-dev libz3-dev pkg-config tar tzdata unzip zlib1g-dev";

const SWIFTLY_USER_INSTALL_SCRIPT = [
  "set -e",
  "TMP_DIR=$(mktemp -d)",
  'cd "$TMP_DIR"',
  'curl -fsSL "https://download.swift.org/swiftly/linux/swiftly-$(uname -m).tar.gz" -o swiftly.tar.gz',
  "tar -zxf swiftly.tar.gz",
  "./swiftly init --quiet-shell-followup -y",
  'ENV_LINE=\'[ -f "$HOME/.local/share/swiftly/env.sh" ] && . "$HOME/.local/share/swiftly/env.sh"\'',
  'grep -qF "$ENV_LINE" "$HOME/.profile" 2>/dev/null || echo "$ENV_LINE" >> "$HOME/.profile"',
  'grep -qF "$ENV_LINE" "$HOME/.bashrc" 2>/dev/null || echo "$ENV_LINE" >> "$HOME/.bashrc"',
  '. "$HOME/.local/share/swiftly/env.sh"',
  "swiftly install --use 6.4",
  "swift --version",
  'rm -rf "$TMP_DIR"',
].join(" && ");

const XTOOL_USER_INSTALL_SCRIPT = [
  "set -e",
  'mkdir -p "$HOME/.local/bin"',
  'curl -fL "https://github.com/xtool-org/xtool/releases/latest/download/xtool-$(uname -m).AppImage" -o "$HOME/.local/bin/xtool.AppImage"',
  'chmod +x "$HOME/.local/bin/xtool.AppImage"',
  'printf \'#!/usr/bin/env bash\\nexec "$HOME/.local/bin/xtool.AppImage" --appimage-extract-and-run "$@"\\n\' > "$HOME/.local/bin/xtool"',
  'chmod +x "$HOME/.local/bin/xtool"',
  'PATH_LINE=\'export PATH="$HOME/.local/bin:$PATH"\'',
  'grep -qF "$PATH_LINE" "$HOME/.profile" 2>/dev/null || echo "$PATH_LINE" >> "$HOME/.profile"',
  'grep -qF "$PATH_LINE" "$HOME/.bashrc" 2>/dev/null || echo "$PATH_LINE" >> "$HOME/.bashrc"',
  'export PATH="$HOME/.local/bin:$PATH"',
  "xtool --version",
].join(" && ");

export function SetupWizard({
  open,
  initialStep,
  targetDistro,
  targetUser,
  usbipDevices,
  usbipLoading,
  isStartingRun,
  onClose,
  onRunCommand,
  onOpenUrl,
  onSelectXip,
  onCreateWslUser,
  onRefreshUsbip,
  onBindDevice,
  onAttachDevice,
}: SetupWizardProps) {
  const [step, setStep] = useState(initialStep);
  const [username, setUsername] = useState(targetUser ?? "");
  const [creatingUser, setCreatingUser] = useState(false);
  const [userError, setUserError] = useState<string | null>(null);
  const [userSuccess, setUserSuccess] = useState<string | null>(null);

  if (!open) return null;

  const distroLabel = targetDistro ?? "Ubuntu-24.04";
  const usernameValid = USERNAME_RE.test(username.trim());

  const handleCreateUser = async () => {
    const trimmed = username.trim();
    if (!USERNAME_RE.test(trimmed)) {
      setUserError("Use 1–31 chars: start with a-z or _, then a-z, 0-9, _ or -.");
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
        isAppError(err) ? err.message : "Could not create Linux user in WSL."
      );
    } finally {
      setCreatingUser(false);
    }
  };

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
        <div className="flex max-h-[65vh] flex-col gap-4 overflow-y-auto p-5 text-xs leading-relaxed text-[var(--color-muted)]">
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
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={isStartingRun}
                  onClick={() =>
                    void onRunCommand({
                      program: "wsl",
                      args: ["--install", "-d", "Ubuntu-24.04", "--no-launch"],
                      label: "wsl --install Ubuntu-24.04 --no-launch",
                    })
                  }
                  className="inline-flex items-center gap-1.5 rounded-[var(--radius-button)] bg-[var(--color-amber)] px-3.5 py-2 font-semibold text-[#0B0D11] hover:bg-[var(--color-orange)] disabled:opacity-60"
                >
                  <Terminal className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Install Ubuntu-24.04</span>
                </button>
              </div>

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
                    disabled={!targetDistro || !usernameValid || creatingUser}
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
                {userError && (
                  <p className="mt-2 text-[11px] text-[var(--color-error)]">{userError}</p>
                )}
                {userSuccess && (
                  <p className="mt-2 text-[11px] text-[var(--color-ok)]">{userSuccess}</p>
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
              {!targetDistro && (
                <p className="text-[var(--color-warn)]">
                  Needs Ubuntu first — complete Step 1.
                </p>
              )}
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={isStartingRun || !targetDistro}
                  onClick={() =>
                    void onRunCommand({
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
                  disabled={isStartingRun || !targetDistro}
                  onClick={() =>
                    void onRunCommand({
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
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={isStartingRun}
                  onClick={() =>
                    void onRunCommand({
                      program: "winget",
                      args: ["install", "--exact", "dorssel.usbipd-win"],
                      label: "winget install usbipd-win",
                    })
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
                  Free Apple ID builds expire after <strong>7 days</strong>. Interactive <code className="font-mono">xtool auth</code> / Apple ID login is scheduled for <strong>Phase 4</strong> — do not enter credentials here.
                </span>
              </div>
              {!targetDistro && (
                <p className="text-[var(--color-warn)]">
                  Needs Ubuntu first — complete Step 1.
                </p>
              )}
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={isStartingRun || !targetDistro}
                  onClick={() =>
                    void onRunCommand({
                      program: "wsl",
                      args: [
                        "-d",
                        targetDistro ?? "",
                        "-u",
                        "root",
                        "-e",
                        "bash",
                        "-lc",
                        "apt-get update && apt-get install -y usbmuxd libimobiledevice-utils curl",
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
                  disabled={isStartingRun || !targetDistro}
                  onClick={() =>
                    void onRunCommand({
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
                  onClick={() => void onOpenUrl("https://developer.apple.com/download/all/")}
                  className="inline-flex items-center gap-1.5 rounded-[var(--radius-button)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3.5 py-2 font-medium text-[var(--color-text)] hover:bg-[var(--color-surface-hover)]"
                >
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Open Apple Downloads</span>
                </button>
                <button
                  type="button"
                  disabled={isStartingRun || !targetDistro}
                  onClick={() => void onSelectXip()}
                  className="inline-flex items-center gap-1.5 rounded-[var(--radius-button)] border border-[var(--color-amber)]/40 bg-[var(--color-amber)]/12 px-3.5 py-2 font-semibold text-[var(--color-amber)] hover:bg-[var(--color-amber)]/20 disabled:opacity-50"
                >
                  <FolderOpen className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>3. Select Xcode.xip &amp; install SDK</span>
                </button>
              </div>
            </>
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
