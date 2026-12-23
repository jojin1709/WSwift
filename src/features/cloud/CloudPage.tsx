// SPDX-License-Identifier: AGPL-3.0-only
import { useEffect, useState } from "react";
import {
  Cloud,
  KeyRound,
  LogOut,
  CheckCircle2,
  AlertCircle,
  Loader2,
  FolderOpen,
  ExternalLink,
  GitBranch,
  Play,
  Info,
  Download,
  Square,
} from "lucide-react";
import {
  formatAppError,
  isAppError,
  listSigningSecrets,
  pickFile,
  pollGithubDeviceFlow,
  uploadSigningSecrets,
  startGithubDeviceFlow,
  type AppError,
  type CloudArtifactResult,
  type CloudRunStatus,
  type DeviceFlowStart,
  type GitHubAuthStatus,
  type Project,
} from "@/lib/tauri";
import { ErrorPanel } from "@/components/ErrorPanel";

function toPanelError(err: unknown, fallbackMessage: string): AppError {
  if (isAppError(err)) return err;
  return {
    code: "UNKNOWN",
    message: fallbackMessage,
    raw: err instanceof Error ? err.message : String(err),
    steps: [],
  };
}

interface CloudPageProps {
  project: Project | null;
  auth: GitHubAuthStatus;
  cloudRun: CloudRunStatus | null;
  artifact: CloudArtifactResult | null;
  isBuilding: boolean;
  statusMessage: string | null;
  buildError: AppError | null;
  lastSuccessRunId: number | null;
  onDownloadAgain: () => Promise<void>;
  onCancelBuild: () => void;
  onSaveToken: (token: string) => Promise<void>;
  onDeleteToken: () => Promise<void>;
  onGithubSignedIn: (status: GitHubAuthStatus) => void;
  onLinkRepo: (slug: string) => Promise<void>;
  onCreateRepo: (name: string, isPrivate: boolean) => Promise<void>;
  onStartCloudBuild: () => Promise<void>;
  onOpenFolder: (projectId: string) => void;
  onOpenUrl: (url: string) => void;
}

export function CloudPage({
  project,
  auth,
  cloudRun,
  artifact,
  isBuilding,
  statusMessage,
  buildError,
  lastSuccessRunId,
  onDownloadAgain,
  onCancelBuild,
  onSaveToken,
  onDeleteToken,
  onGithubSignedIn,
  onLinkRepo,
  onCreateRepo,
  onStartCloudBuild,
  onOpenFolder,
  onOpenUrl,
}: CloudPageProps) {
  const [tokenInput, setTokenInput] = useState("");
  const [repoInput, setRepoInput] = useState(project?.githubRepo ?? "");
  const [newRepoName, setNewRepoName] = useState(project?.name ?? "");
  const [busy, setBusy] = useState(false);
  const [downloadingAgain, setDownloadingAgain] = useState(false);
  const [error, setError] = useState<AppError | null>(null);

  const [device, setDevice] = useState<DeviceFlowStart | null>(null);
  const [deviceBusy, setDeviceBusy] = useState(false);
  const [deviceError, setDeviceError] = useState<string | null>(null);

  const handleStartGithubLogin = async () => {
    setDeviceError(null);
    setDeviceBusy(true);
    try {
      const started = await startGithubDeviceFlow();
      setDevice(started);
    } catch (err) {
      setDeviceError(formatAppError(err, "Could not start GitHub sign-in."));
    } finally {
      setDeviceBusy(false);
    }
  };

  // Poll the device-flow token endpoint until GitHub returns a token.
  useEffect(() => {
    if (!device) return;
    let active = true;
    let timer: number | undefined;
    const poll = async () => {
      try {
        const status = await pollGithubDeviceFlow(device.deviceCode);
        if (!active) return;
        if (status) {
          setDevice(null);
          onGithubSignedIn(status);
          return;
        }
        timer = window.setTimeout(poll, device.interval * 1000);
      } catch (err) {
        if (active) {
          setDevice(null);
          setDeviceError(formatAppError(err, "GitHub sign-in failed."));
        }
      }
    };
    timer = window.setTimeout(poll, device.interval * 1000);
    return () => {
      active = false;
      if (timer) window.clearTimeout(timer);
    };
  }, [device, onGithubSignedIn]);

  // Optional cloud signing material (uploaded to GitHub Actions secrets).
  const [p12Path, setP12Path] = useState<string | null>(null);
  const [certPassword, setCertPassword] = useState("");
  const [profilePath, setProfilePath] = useState<string | null>(null);
  const [signingSecrets, setSigningSecrets] = useState<string[]>([]);
  const [signingBusy, setSigningBusy] = useState(false);
  const [signingError, setSigningError] = useState<AppError | null>(null);
  const [signingNote, setSigningNote] = useState<string | null>(null);

  useEffect(() => {
    if (!project || !auth.authenticated) {
      setSigningSecrets([]);
      return;
    }
    let active = true;
    listSigningSecrets(project.id)
      .then((names) => {
        if (active) setSigningSecrets(names);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [project, auth.authenticated]);

  const basename = (path: string) => path.split(/[\\/]/).pop() ?? path;

  const handleSaveSigning = async () => {
    if (!project) return;
    setSigningBusy(true);
    setSigningError(null);
    setSigningNote(null);
    try {
      const uploaded = await uploadSigningSecrets(
        project.id,
        p12Path,
        certPassword.length > 0 ? certPassword : null,
        profilePath
      );
      setSigningNote(`Uploaded to GitHub: ${uploaded.join(", ")}`);
      setCertPassword("");
      setSigningSecrets(await listSigningSecrets(project.id));
    } catch (err) {
      setSigningError(toPanelError(err, "Could not save signing secrets."));
    } finally {
      setSigningBusy(false);
    }
  };

  const handleDownloadAgain = async () => {
    setDownloadingAgain(true);
    try {
      await onDownloadAgain();
    } finally {
      setDownloadingAgain(false);
    }
  };

  const handleSaveToken = async () => {
    setError(null);
    setBusy(true);
    try {
      await onSaveToken(tokenInput);
      setTokenInput("");
    } catch (err) {
      setError(toPanelError(err, "Could not validate token."));
    } finally {
      setBusy(false);
    }
  };

  const handleLinkRepo = async () => {
    setError(null);
    setBusy(true);
    try {
      await onLinkRepo(repoInput);
    } catch (err) {
      setError(toPanelError(err, "Could not link repository."));
    } finally {
      setBusy(false);
    }
  };

  const handleCreateRepo = async () => {
    setError(null);
    setBusy(true);
    try {
      await onCreateRepo(newRepoName, true);
    } catch (err) {
      setError(toPanelError(err, "Could not create repository."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-5">
      <div className="glass-card flex flex-col gap-3 p-5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <Cloud className="h-5 w-5 text-[var(--color-amber)]" aria-hidden="true" />
            <div>
              <h1 className="text-base font-semibold text-[var(--color-text)]">
                Cloud Mac Builds
              </h1>
              <p className="text-xs text-[var(--color-muted)]">
                Build iOS SwiftPM apps on GitHub Actions <code className="font-mono">macos-latest</code> using <code className="font-mono">xtool</code>.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {isBuilding && (
              <button
                type="button"
                onClick={onCancelBuild}
                className="inline-flex items-center gap-1.5 rounded-[var(--radius-button)] border border-[var(--color-error)]/50 bg-[var(--color-error)]/10 px-3 py-2 text-xs font-semibold text-[var(--color-error)] hover:bg-[var(--color-error)]/20"
              >
                <Square className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Cancel build</span>
              </button>
            )}
            <button
              type="button"
              disabled={!auth.authenticated || !project?.githubRepo || isBuilding}
              onClick={() => void onStartCloudBuild()}
              className="amber-glow inline-flex items-center gap-1.5 rounded-[var(--radius-button)] bg-[var(--color-amber)] px-4 py-2 text-xs font-semibold text-[#0B0D11] hover:bg-[var(--color-orange)] disabled:opacity-50"
            >
              {isBuilding ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Play className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>{isBuilding ? "Building..." : "Build on Cloud Mac"}</span>
            </button>
          </div>
        </div>

        <div className="flex items-start gap-2 rounded-[var(--radius-button)] border border-[var(--color-info)]/30 bg-[var(--color-info)]/10 p-3 text-xs text-[var(--color-text)]">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-[var(--color-info)]" aria-hidden="true" />
          <span>
            This produces an <strong>unsigned IPA</strong>. To install it on an iPhone you need to sign it (AltStore, Sideloadly, or <code className="font-mono">xtool</code>) or add signing secrets (<code className="font-mono">APPLE_CERT_P12_BASE64</code>, <code className="font-mono">APPLE_PROVISION_PROFILE_BASE64</code>) to the repo. Private repos use a <strong>10x macOS minute multiplier</strong> (~10 min build = 100 minutes); public repos are free.
          </span>
        </div>

        {error && <ErrorPanel error={error} />}
        {buildError && <ErrorPanel error={buildError} />}
        {statusMessage && (
          <p className="max-h-64 overflow-auto whitespace-pre-wrap break-words font-mono text-[11px] leading-relaxed text-[var(--color-amber)]">
            {statusMessage}
          </p>
        )}
      </div>

      {/* GitHub Token Card */}
      <section className="glass-card flex flex-col gap-3 p-5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm font-semibold text-[var(--color-text)]">
            <KeyRound className="h-4 w-4 text-[var(--color-muted)]" aria-hidden="true" />
            <span>GitHub Authentication</span>
          </div>
          {auth.authenticated && (
            <button
              type="button"
              onClick={() => void onDeleteToken()}
              className="inline-flex items-center gap-1 rounded border border-[var(--color-border)] px-2.5 py-1 text-[11px] text-[var(--color-muted)] hover:text-[var(--color-error)]"
            >
              <LogOut className="h-3 w-3" aria-hidden="true" />
              <span>Sign out</span>
            </button>
          )}
        </div>

        {auth.authenticated ? (
          <div className="flex items-center gap-2 text-xs text-[var(--color-ok)]">
            <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
            <span>
              Signed in as <strong>{auth.login}</strong> (token stored securely in Windows Credential Manager).
            </span>
          </div>
        ) : (
          <>
            <p className="text-xs text-[var(--color-muted)]">
              Paste a GitHub Personal Access Token with <strong>repo</strong> and <strong>workflow</strong> scopes. It is validated via <code className="font-mono">GET /user</code> and stored only in Windows Credential Manager (never in SQLite or logs).
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void handleStartGithubLogin()}
                disabled={deviceBusy || device !== null}
                className="rounded-[var(--radius-button)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3.5 py-1.5 text-xs font-semibold text-[var(--color-text)] hover:bg-[var(--color-surface-hover)] disabled:opacity-50"
              >
                {deviceBusy ? "Starting…" : "Sign in with GitHub"}
              </button>
              {device && (
                <span className="text-[11px] text-[var(--color-amber)]">
                  Enter code <strong className="font-mono">{device.userCode}</strong> at{" "}
                  <button
                    type="button"
                    onClick={() => onOpenUrl(device.verificationUri)}
                    className="underline"
                  >
                    github.com/login/device
                  </button>{" "}
                  (waiting…)
                </span>
              )}
              {deviceError && (
                <span className="text-[11px] text-[var(--color-error)]">{deviceError}</span>
              )}
            </div>
            <div className="flex items-center gap-2">
              <input
                type="password"
                value={tokenInput}
                onChange={(e) => setTokenInput(e.target.value)}
                placeholder="ghp_... or github_pat_..."
                className="flex-1 rounded-[var(--radius-button)] border border-[var(--color-border)] bg-[var(--color-bg)] px-3 py-1.5 font-mono text-xs text-[var(--color-text)]"
              />
              <button
                type="button"
                disabled={busy || tokenInput.trim().length === 0}
                onClick={() => void handleSaveToken()}
                className="rounded-[var(--radius-button)] bg-[var(--color-amber)] px-3.5 py-1.5 text-xs font-semibold text-[#0B0D11] hover:bg-[var(--color-orange)] disabled:opacity-50"
              >
                {busy ? "Validating..." : "Validate & save"}
              </button>
            </div>
          </>
        )}
      </section>

      {/* Repository Link Card */}
      <section className="glass-card flex flex-col gap-3 p-5">
        <div className="flex items-center gap-2 text-sm font-semibold text-[var(--color-text)]">
          <GitBranch className="h-4 w-4 text-[var(--color-muted)]" aria-hidden="true" />
          <span>Linked Repository</span>
        </div>

        {!project ? (
          <p className="text-xs text-[var(--color-muted)]">
            Select or create an active project on the Projects tab first.
          </p>
        ) : (
          <div className="flex flex-col gap-3">
            <p className="text-xs text-[var(--color-muted)]">
              Project: <strong className="text-[var(--color-text)]">{project.name}</strong>
              {project.githubRepo ? (
                <>
                  {" "}
                  · Linked to{" "}
                  <code className="font-mono text-[var(--color-amber)]">
                    {project.githubRepo}
                  </code>
                </>
              ) : (
                " · Not linked yet"
              )}
            </p>

            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={repoInput}
                  onChange={(e) => setRepoInput(e.target.value)}
                  placeholder="owner/repo"
                  className="flex-1 rounded-[var(--radius-button)] border border-[var(--color-border)] bg-[var(--color-bg)] px-3 py-1.5 font-mono text-xs text-[var(--color-text)]"
                />
                <button
                  type="button"
                  disabled={busy || !repoInput.includes("/")}
                  onClick={() => void handleLinkRepo()}
                  className="rounded-[var(--radius-button)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-1.5 text-xs font-medium text-[var(--color-text)] hover:bg-[var(--color-surface-hover)] disabled:opacity-50"
                >
                  Use existing
                </button>
              </div>

              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={newRepoName}
                  onChange={(e) => setNewRepoName(e.target.value)}
                  placeholder="New private repo name"
                  className="flex-1 rounded-[var(--radius-button)] border border-[var(--color-border)] bg-[var(--color-bg)] px-3 py-1.5 font-mono text-xs text-[var(--color-text)]"
                />
                <button
                  type="button"
                  disabled={busy || !auth.authenticated || !newRepoName.trim()}
                  onClick={() => void handleCreateRepo()}
                  className="rounded-[var(--radius-button)] bg-[var(--color-amber)] px-3 py-1.5 text-xs font-semibold text-[#0B0D11] hover:bg-[var(--color-orange)] disabled:opacity-50"
                >
                  Create private repo
                </button>
              </div>
            </div>
          </div>
        )}
      </section>

      {/* Optional cloud signing secrets */}
      <section className="glass-card flex flex-col gap-3 p-5">
        <div className="flex items-center gap-2 text-sm font-semibold text-[var(--color-text)]">
          <KeyRound className="h-4 w-4 text-[var(--color-muted)]" aria-hidden="true" />
          <span>Cloud signing (optional)</span>
        </div>
        <p className="text-xs text-[var(--color-muted)]">
          Without these, cloud builds produce an <strong>unsigned IPA</strong> (sign it later
          with AltStore or Sideloadly). Secrets are sealed-box encrypted and stored only as
          GitHub Actions secrets — never on this PC.
        </p>
        {!project ? (
          <p className="text-xs text-[var(--color-muted)]">Select a project first.</p>
        ) : (
          <>
            {signingError && <ErrorPanel error={signingError} />}
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  void pickFile("Choose Apple .p12 certificate", ["p12", "pfx"]).then(
                    (picked) => picked && setP12Path(picked)
                  )
                }
                className="max-w-56 truncate rounded-[var(--radius-button)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-1.5 text-xs font-medium text-[var(--color-text)] hover:bg-[var(--color-surface-hover)]"
              >
                {p12Path ? basename(p12Path) : "Choose .p12 certificate"}
              </button>
              <input
                type="password"
                value={certPassword}
                onChange={(e) => setCertPassword(e.target.value)}
                placeholder="Certificate password"
                aria-label="Certificate password"
                className="rounded-[var(--radius-button)] border border-[var(--color-border)] bg-[var(--color-bg)] px-3 py-1.5 text-xs text-[var(--color-text)]"
              />
              <button
                type="button"
                onClick={() =>
                  void pickFile("Choose provisioning profile", ["mobileprovision"]).then(
                    (picked) => picked && setProfilePath(picked)
                  )
                }
                className="max-w-56 truncate rounded-[var(--radius-button)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-1.5 text-xs font-medium text-[var(--color-text)] hover:bg-[var(--color-surface-hover)]"
              >
                {profilePath ? basename(profilePath) : "Choose .mobileprovision"}
              </button>
              <button
                type="button"
                disabled={
                  signingBusy || (!p12Path && !profilePath && certPassword.length === 0)
                }
                onClick={() => void handleSaveSigning()}
                className="rounded-[var(--radius-button)] bg-[var(--color-amber)] px-3.5 py-1.5 text-xs font-semibold text-[#0B0D11] hover:bg-[var(--color-orange)] disabled:opacity-50"
              >
                {signingBusy ? "Uploading…" : "Save signing secrets"}
              </button>
            </div>
            {signingSecrets.length > 0 && (
              <p className="text-[11px] text-[var(--color-ok)]">
                On GitHub: {signingSecrets.join(", ")}
              </p>
            )}
            {signingNote && (
              <p className="text-[11px] text-[var(--color-ok)]">{signingNote}</p>
            )}
            <p className="text-[11px] text-[var(--color-muted)]">
              Free Apple ID builds expire after 7 days; a secondary Apple ID is recommended.
            </p>
          </>
        )}
      </section>

      {/* Live Run Steps & Artifact */}
      {(cloudRun || artifact || lastSuccessRunId !== null) && (
        <section className="glass-card flex flex-col gap-3 p-5">
          {cloudRun && (
            <>
              <div className="flex items-center justify-between text-xs">
                <div className="flex items-center gap-2 font-semibold text-[var(--color-text)]">
                  <span>Run #{cloudRun.runId}</span>
                  <span className="rounded bg-white/5 px-2 py-0.5 font-mono text-[10px] text-[var(--color-amber)]">
                    {cloudRun.conclusion ?? cloudRun.status}
                  </span>
                  {cloudRun.estimatedMacosMinutes > 0 && (
                    <span className="text-[11px] font-normal text-[var(--color-muted)]">
                      ~{cloudRun.estimatedMacosMinutes} macOS min
                    </span>
                  )}
                </div>
                {cloudRun.htmlUrl && (
                  <button
                    type="button"
                    onClick={() => onOpenUrl(cloudRun.htmlUrl)}
                    className="inline-flex items-center gap-1 text-[11px] text-[var(--color-info)] hover:underline"
                  >
                    <ExternalLink className="h-3 w-3" aria-hidden="true" />
                    <span>View on GitHub</span>
                  </button>
                )}
              </div>

              {cloudRun.steps.length > 0 && (
                <ul className="flex flex-col gap-1 font-mono text-[11px]">
                  {cloudRun.steps.map((st, idx) => (
                    <li key={`${st.name}-${idx}`} className="flex items-center gap-2">
                      {st.conclusion === "success" ? (
                        <CheckCircle2 className="h-3.5 w-3.5 text-[var(--color-ok)]" />
                      ) : st.conclusion === "failure" ? (
                        <AlertCircle className="h-3.5 w-3.5 text-[var(--color-error)]" />
                      ) : st.status === "in_progress" ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--color-amber)]" />
                      ) : (
                        <span className="h-2 w-2 rounded-full bg-[var(--color-muted)]" />
                      )}
                      <span className="text-[var(--color-text)]">{st.name}</span>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}

          {artifact && project && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-button)] border border-[var(--color-ok)]/30 bg-[var(--color-ok)]/10 px-3 py-2 text-xs">
              <span className="text-[var(--color-ok)]">
                Downloaded <strong>{artifact.artifactName}</strong> to{" "}
                <code className="font-mono">{artifact.outputDir}</code>
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={downloadingAgain || isBuilding}
                  onClick={() => void handleDownloadAgain()}
                  className="inline-flex items-center gap-1 rounded border border-[var(--color-ok)]/40 px-2.5 py-1 text-[11px] font-medium text-[var(--color-ok)] hover:bg-[var(--color-ok)]/10 disabled:opacity-50"
                >
                  {downloadingAgain ? (
                    <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                  ) : (
                    <Download className="h-3 w-3" aria-hidden="true" />
                  )}
                  <span>{downloadingAgain ? "Downloading..." : "Download again"}</span>
                </button>
                <button
                  type="button"
                  onClick={() => onOpenFolder(project.id)}
                  className="inline-flex items-center gap-1 rounded border border-[var(--color-ok)]/40 px-2.5 py-1 text-[11px] font-medium text-[var(--color-ok)] hover:bg-[var(--color-ok)]/10"
                >
                  <FolderOpen className="h-3 w-3" aria-hidden="true" />
                  <span>Open IPA folder</span>
                </button>
              </div>
            </div>
          )}

          {!artifact && lastSuccessRunId !== null && project && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-button)] border border-[var(--color-ok)]/30 bg-[var(--color-ok)]/10 px-3 py-2 text-xs">
              <span className="text-[var(--color-ok)]">
                Last successful build: <strong>Run #{lastSuccessRunId}</strong> (unsigned IPA in{" "}
                <code className="font-mono">build/</code>)
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={downloadingAgain || isBuilding}
                  onClick={() => void handleDownloadAgain()}
                  className="inline-flex items-center gap-1 rounded border border-[var(--color-ok)]/40 px-2.5 py-1 text-[11px] font-medium text-[var(--color-ok)] hover:bg-[var(--color-ok)]/10 disabled:opacity-50"
                >
                  {downloadingAgain ? (
                    <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                  ) : (
                    <Download className="h-3 w-3" aria-hidden="true" />
                  )}
                  <span>{downloadingAgain ? "Downloading..." : "Download again"}</span>
                </button>
                <button
                  type="button"
                  onClick={() => onOpenFolder(project.id)}
                  className="inline-flex items-center gap-1 rounded border border-[var(--color-ok)]/40 px-2.5 py-1 text-[11px] font-medium text-[var(--color-ok)] hover:bg-[var(--color-ok)]/10"
                >
                  <FolderOpen className="h-3 w-3" aria-hidden="true" />
                  <span>Open IPA folder</span>
                </button>
              </div>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
