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
} from "lucide-react";
import type { StartRunRequest } from "@/lib/tauri";

interface SetupWizardProps {
  open: boolean;
  initialStep: number;
  targetDistro: string | null;
  isStartingRun: boolean;
  onClose: () => void;
  onRunCommand: (request: StartRunRequest) => Promise<void>;
  onOpenUrl: (url: string) => Promise<void>;
  onSelectXip: () => Promise<void>;
}

const STEPS = [
  { id: "wsl", title: "WSL2 & Ubuntu" },
  { id: "swift", title: "Swift 6.4 & usbmuxd" },
  { id: "usbipd", title: "USBIPD iPhone" },
  { id: "xtool", title: "xtool & Xcode.xip" },
] as const;

const SWIFTLY_INSTALL_SCRIPT = [
  "set -e",
  "apt-get update && apt-get install -y curl tar gzip binutils git gnupg2 libc6-dev libcurl4-openssl-dev libedit2 libgcc-13-dev libncurses-dev libpython3-dev libsqlite3-0 libstdc++-13-dev libxml2-dev libz3-dev pkg-config tzdata unzip zlib1g-dev",
  "TMP_DIR=$(mktemp -d)",
  "cd \"$TMP_DIR\"",
  "curl -fsSL \"https://download.swift.org/swiftly/linux/swiftly-$(uname -m).tar.gz\" -o swiftly.tar.gz",
  "tar -zxf swiftly.tar.gz",
  "./swiftly init --quiet-shell-followup -y",
  "export PATH=\"${SWIFTLY_HOME_DIR:-$HOME/.local/share/swiftly}/bin:$PATH\"",
  "swiftly install --use 6.4",
  "swift --version",
  "rm -rf \"$TMP_DIR\"",
].join(" && ");

export function SetupWizard({
  open,
  initialStep,
  targetDistro,
  isStartingRun,
  onClose,
  onRunCommand,
  onOpenUrl,
  onSelectXip,
}: SetupWizardProps) {
  const [step, setStep] = useState(initialStep);

  if (!open) return null;

  const distroLabel = targetDistro ?? "Ubuntu-24.04";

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
              {targetDistro ? ` · Target: ${targetDistro}` : ""}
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
        <div className="flex flex-col gap-4 p-5 text-xs leading-relaxed text-[var(--color-muted)]">
          {step === 0 && (
            <>
              <p className="text-[var(--color-text)]">
                iOS builds on Windows run inside WSL2 using <strong>Ubuntu-24.04</strong> (Docker Desktop&apos;s internal distros are ignored automatically).
              </p>
              <div className="flex items-start gap-2 rounded-[var(--radius-button)] border border-[var(--color-warn)]/30 bg-[var(--color-warn)]/10 p-3 text-[var(--color-text)]">
                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-[var(--color-warn)]" aria-hidden="true" />
                <span>
                  Installing WSL2 / Ubuntu-24.04 asks for administrator permission (UAC) because Windows enables Linux virtualization components. A reboot may be required afterward.
                </span>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={isStartingRun}
                  onClick={() =>
                    void onRunCommand({
                      program: "wsl",
                      args: ["--install", "-d", "Ubuntu-24.04"],
                      label: "wsl --install Ubuntu-24.04",
                    })
                  }
                  className="inline-flex items-center gap-1.5 rounded-[var(--radius-button)] bg-[var(--color-amber)] px-3.5 py-2 font-semibold text-[#0B0D11] hover:bg-[var(--color-orange)] disabled:opacity-60"
                >
                  <Terminal className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Install Ubuntu-24.04</span>
                </button>
                <button
                  type="button"
                  disabled={isStartingRun}
                  onClick={() =>
                    void onRunCommand({
                      program: "wsl",
                      args: ["-l", "-v"],
                      label: "wsl -l -v",
                    })
                  }
                  className="inline-flex items-center gap-1.5 rounded-[var(--radius-button)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3.5 py-2 font-medium text-[var(--color-text)] hover:bg-[var(--color-surface-hover)] disabled:opacity-60"
                >
                  <span>List WSL distros</span>
                </button>
              </div>
            </>
          )}

          {step === 1 && (
            <>
              <p className="text-[var(--color-text)]">
                Inside <code className="font-mono">{distroLabel}</code>, WSwift installs <strong>Swift 6.4</strong> via the official <code className="font-mono">swiftly</code> installer from <code className="font-mono">swift.org</code>, plus <code className="font-mono">usbmuxd</code> for iPhone communication.
              </p>
              <div className="flex items-start gap-2 rounded-[var(--radius-button)] border border-[var(--color-info)]/30 bg-[var(--color-info)]/10 p-3 text-[var(--color-text)]">
                <Info className="mt-0.5 h-4 w-4 shrink-0 text-[var(--color-info)]" aria-hidden="true" />
                <span>
                  These commands run inside WSL as <code className="font-mono">root</code> (<code className="font-mono">wsl -d {distroLabel} -u root</code>) so no interactive sudo password prompt blocks the log drawer.
                </span>
              </div>
              {!targetDistro && (
                <p className="text-[var(--color-warn)]">
                  Needs Ubuntu first — go back to Step 1 to install Ubuntu-24.04.
                </p>
              )}
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={isStartingRun || !targetDistro}
                  onClick={() =>
                    void onRunCommand({
                      program: "wsl",
                      args: ["-d", targetDistro ?? "", "-u", "root", "-e", "bash", "-lc", SWIFTLY_INSTALL_SCRIPT],
                      label: `install Swift 6.4 (${targetDistro})`,
                    })
                  }
                  className="inline-flex items-center gap-1.5 rounded-[var(--radius-button)] bg-[var(--color-amber)] px-3.5 py-2 font-semibold text-[#0B0D11] hover:bg-[var(--color-orange)] disabled:opacity-50"
                >
                  <Terminal className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Install Swift 6.4 (swiftly)</span>
                </button>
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
                        "apt-get update && apt-get install -y usbmuxd libimobiledevice-utils curl unzip",
                      ],
                      label: `install usbmuxd (${targetDistro})`,
                    })
                  }
                  className="inline-flex items-center gap-1.5 rounded-[var(--radius-button)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3.5 py-2 font-medium text-[var(--color-text)] hover:bg-[var(--color-surface-hover)] disabled:opacity-50"
                >
                  <Terminal className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Install usbmuxd &amp; deps</span>
                </button>
                <button
                  type="button"
                  onClick={() => void onOpenUrl("https://www.swift.org/install/linux/")}
                  className="inline-flex items-center gap-1.5 rounded-[var(--radius-button)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3.5 py-2 font-medium text-[var(--color-text)] hover:bg-[var(--color-surface-hover)]"
                >
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>swift.org Linux guide</span>
                </button>
              </div>
            </>
          )}

          {step === 2 && (
            <>
              <p className="text-[var(--color-text)]">
                Install <code className="font-mono">usbipd-win</code> via <code className="font-mono">winget</code>, plug in your iPhone via USB, and share it with WSL2.
              </p>
              <div className="flex items-start gap-2 rounded-[var(--radius-button)] border border-[var(--color-warn)]/30 bg-[var(--color-warn)]/10 p-3 text-[var(--color-text)]">
                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-[var(--color-warn)]" aria-hidden="true" />
                <span>
                  Both installing <code className="font-mono">usbipd-win</code> and running <code className="font-mono">usbipd bind --busid &lt;ID&gt;</code> require administrator permission (UAC) because they install/configure a USB passthrough driver.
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
                  disabled={isStartingRun}
                  onClick={() =>
                    void onRunCommand({
                      program: "usbipd",
                      args: ["list"],
                      label: "usbipd list",
                    })
                  }
                  className="inline-flex items-center gap-1.5 rounded-[var(--radius-button)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3.5 py-2 font-medium text-[var(--color-text)] hover:bg-[var(--color-surface-hover)] disabled:opacity-60"
                >
                  <span>List USB devices</span>
                </button>
              </div>
            </>
          )}

          {step === 3 && (
            <>
              <p className="text-[var(--color-text)]">
                Install <code className="font-mono">xtool</code> inside <code className="font-mono">{distroLabel}</code>, then download <code className="font-mono">Xcode.xip</code> manually from Apple (free Apple ID works) and select it below.
              </p>
              <div className="flex items-start gap-2 rounded-[var(--radius-button)] border border-[var(--color-info)]/30 bg-[var(--color-info)]/10 p-3 text-[var(--color-text)]">
                <Info className="mt-0.5 h-4 w-4 shrink-0 text-[var(--color-info)]" aria-hidden="true" />
                <span>
                  Free Apple ID builds expire after <strong>7 days</strong>. Consider using a secondary Apple ID for development. WSwift never stores or logs your password or 2FA codes.
                </span>
              </div>
              {!targetDistro && (
                <p className="text-[var(--color-warn)]">
                  Needs Ubuntu first — go back to Step 1 to install Ubuntu-24.04.
                </p>
              )}
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => void onOpenUrl("https://xtool.sh/")}
                  className="inline-flex items-center gap-1.5 rounded-[var(--radius-button)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3.5 py-2 font-medium text-[var(--color-text)] hover:bg-[var(--color-surface-hover)]"
                >
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>xtool install guide</span>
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
                  className="inline-flex items-center gap-1.5 rounded-[var(--radius-button)] bg-[var(--color-amber)] px-3.5 py-2 font-semibold text-[#0B0D11] hover:bg-[var(--color-orange)] disabled:opacity-50"
                >
                  <FolderOpen className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Select Xcode.xip &amp; install SDK</span>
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
