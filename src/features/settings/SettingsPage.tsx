// SPDX-License-Identifier: AGPL-3.0-only
import { useEffect, useMemo, useState } from "react";
import {
  Cloud,
  Download,
  FolderOpen,
  Info,
  KeyRound,
  Loader2,
  LogOut,
  Monitor,
  RefreshCw,
  Terminal,
  Type,
} from "lucide-react";
import { updateStatusText, type UpdateInfo } from "@/lib/updates";
import {
  checkForUpdates,
  formatAppError,
  getAppInfo,
  installUpdateAndRestart,
  isAppError,
  openExternalUrl,
  openLogsFolder,
  pickFolder,
  type AppError,
  type AppSettings,
  type GitHubAuthStatus,
} from "@/lib/tauri";
import { ErrorPanel } from "@/components/ErrorPanel";

interface SettingsPageProps {
  settings: AppSettings;
  auth: GitHubAuthStatus;
  onSaveDistro: (distro: string) => Promise<void>;
  onSaveUser: (username: string) => Promise<void>;
  onSaveSetting: (key: string, value: string) => Promise<void>;
  onSignOutGithub: () => Promise<void>;
}

const FONT_SIZES = [11, 12, 13, 14, 16, 18];
const KNOWN_DISTROS = ["Ubuntu-24.04", "Ubuntu", "Debian"];

function toPanelError(err: unknown, fallbackMessage: string): AppError {
  if (isAppError(err)) return err;
  return {
    code: "UNKNOWN",
    message: fallbackMessage,
    raw: err instanceof Error ? err.message : String(err),
    steps: [],
  };
}

/**
 * Settings page: WSL target, project defaults, GitHub, editor, appearance
 * and About. Everything persists in the SQLite settings table.
 */
export function SettingsPage({
  settings,
  auth,
  onSaveDistro,
  onSaveUser,
  onSaveSetting,
  onSignOutGithub,
}: SettingsPageProps) {
  const [distroDraft, setDistroDraft] = useState(settings.wslDistro ?? "");
  const [userDraft, setUserDraft] = useState(settings.wslUser ?? "");
  const [parentDraft, setParentDraft] = useState(settings.defaultParentDir);
  const [wordWrap, setWordWrap] = useState(settings.editorWordWrap);
  const [reduceMotion, setReduceMotion] = useState(settings.reduceMotion);
  const [notifyBuild, setNotifyBuild] = useState(settings.notifyBuildFinished);
  const [oauthClientDraft, setOauthClientDraft] = useState(
    settings.githubOauthClientId ?? ""
  );
  const [panelError, setPanelError] = useState<AppError | null>(null);
  const [savedNote, setSavedNote] = useState<string | null>(null);
  const [version, setVersion] = useState<string | null>(null);
  const [updateState, setUpdateState] = useState<
    "idle" | "checking" | "uptodate" | "available" | "error"
  >("idle");
  const [updateInfo, setUpdateInfo] = useState<UpdateInfo | null>(null);
  const [updateError, setUpdateError] = useState<string | null>(null);
  const [installingUpdate, setInstallingUpdate] = useState(false);

  useEffect(() => {
    setDistroDraft(settings.wslDistro ?? "");
  }, [settings.wslDistro]);
  useEffect(() => {
    setUserDraft(settings.wslUser ?? "");
  }, [settings.wslUser]);
  useEffect(() => {
    setParentDraft(settings.defaultParentDir);
  }, [settings.defaultParentDir]);
  useEffect(() => {
    setWordWrap(settings.editorWordWrap);
  }, [settings.editorWordWrap]);
  useEffect(() => {
    setReduceMotion(settings.reduceMotion);
  }, [settings.reduceMotion]);
  useEffect(() => {
    setNotifyBuild(settings.notifyBuildFinished);
  }, [settings.notifyBuildFinished]);
  useEffect(() => {
    setOauthClientDraft(settings.githubOauthClientId ?? "");
  }, [settings.githubOauthClientId]);

  useEffect(() => {
    let active = true;
    getAppInfo()
      .then((info) => {
        if (active) setVersion(info.version);
      })
      .catch(() => {
        if (active) setVersion("0.1.0");
      });
    return () => {
      active = false;
    };
  }, []);

  const distroOptions = useMemo(() => {
    const options = new Set<string>(KNOWN_DISTROS);
    if (settings.wslDistro) options.add(settings.wslDistro);
    if (distroDraft.trim()) options.add(distroDraft.trim());
    return [...options];
  }, [settings.wslDistro, distroDraft]);

  const runSave = async (
    what: string,
    action: () => Promise<void>,
    successNote?: string
  ) => {
    setPanelError(null);
    setSavedNote(null);
    try {
      await action();
      setSavedNote(successNote ?? `${what} saved.`);
    } catch (err) {
      setPanelError(toPanelError(err, `Could not save ${what.toLowerCase()}.`));
    }
  };

  const handleBrowseParent = async () => {
    const folder = await pickFolder("Choose default parent folder for new projects");
    if (folder) setParentDraft(folder);
  };

  const handleCheckUpdates = async () => {
    setUpdateState("checking");
    setUpdateError(null);
    try {
      const info = await checkForUpdates();
      setUpdateInfo(info);
      setUpdateState(info ? "available" : "uptodate");
    } catch (err) {
      setUpdateState("error");
      setUpdateError(formatAppError(err, "Could not check for updates."));
    }
  };

  const handleInstallUpdate = async () => {
    setInstallingUpdate(true);
    try {
      await installUpdateAndRestart();
    } catch (err) {
      setInstallingUpdate(false);
      setUpdateState("error");
      setUpdateError(formatAppError(err, "Could not install the update."));
    }
  };

  const inputClass =
    "rounded-[var(--radius-button)] border border-[var(--color-border)] bg-[var(--color-bg)] px-3 py-1.5 text-xs text-[var(--color-text)]";
  const saveButtonClass =
    "rounded-[var(--radius-button)] bg-[var(--color-amber)] px-3 py-1.5 text-xs font-semibold text-[#0B0D11] hover:bg-[var(--color-orange)] disabled:opacity-50";
  const sectionTitleClass = "flex items-center gap-2 text-sm font-semibold text-[var(--color-text)]";

  return (
    <div className="flex flex-col gap-5">
      <div>
        <h1 className="text-base font-semibold text-[var(--color-text)]">Settings</h1>
        <p className="mt-0.5 text-xs text-[var(--color-muted)]">
          Saved locally in WSwift's SQLite settings table.
        </p>
      </div>

      {panelError && <ErrorPanel error={panelError} />}
      {savedNote && <p className="text-xs text-[var(--color-ok)]">{savedNote}</p>}

      {/* WSL */}
      <section className="glass-card flex flex-col gap-3 p-5">
        <div className={sectionTitleClass}>
          <Terminal className="h-4 w-4 text-[var(--color-amber)]" aria-hidden="true" />
          <span>WSL (Linux builds)</span>
        </div>
        <p className="text-xs leading-relaxed text-[var(--color-muted)]">
          iPhone builds run <code className="font-mono">xtool</code> inside WSL2. Free Apple ID
          builds made this way expire after <strong>7 days</strong>; use a secondary Apple ID.
        </p>
        <div className="flex flex-wrap items-end gap-2">
          <label className="flex flex-col gap-1 text-[11px] font-medium text-[var(--color-text)]">
            Target distro
            <select
              value={distroDraft}
              onChange={(e) => setDistroDraft(e.target.value)}
              aria-label="Target WSL distro"
              className={inputClass}
            >
              <option value="">None selected</option>
              {distroOptions.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            disabled={!distroDraft.trim()}
            onClick={() =>
              void runSave("WSL distro", () => onSaveDistro(distroDraft.trim()))
            }
            className={saveButtonClass}
          >
            Save distro
          </button>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <label className="flex flex-col gap-1 text-[11px] font-medium text-[var(--color-text)]">
            Linux user
            <input
              type="text"
              value={userDraft}
              onChange={(e) => setUserDraft(e.target.value)}
              placeholder="e.g. jojin"
              aria-label="Linux username"
              className={`${inputClass} w-48 font-mono`}
            />
          </label>
          <button
            type="button"
            disabled={!userDraft.trim()}
            onClick={() => void runSave("Linux user", () => onSaveUser(userDraft.trim()))}
            className={saveButtonClass}
          >
            Save user
          </button>
        </div>
        <p className="text-[11px] text-[var(--color-muted)]">
          Lowercase letters, digits, underscores and hyphens (max 31). New here? The Setup
          Wizard creates the user for you.
        </p>
      </section>

      {/* Projects */}
      <section className="glass-card flex flex-col gap-3 p-5">
        <div className={sectionTitleClass}>
          <FolderOpen className="h-4 w-4 text-[var(--color-amber)]" aria-hidden="true" />
          <span>Projects</span>
        </div>
        <label className="flex flex-col gap-1 text-[11px] font-medium text-[var(--color-text)]">
          Default parent folder for new projects
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={parentDraft}
              onChange={(e) => setParentDraft(e.target.value)}
              aria-label="Default parent folder"
              className={`${inputClass} min-w-0 flex-1 font-mono`}
            />
            <button
              type="button"
              onClick={() => void handleBrowseParent()}
              className="rounded-[var(--radius-button)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-1.5 text-xs font-medium text-[var(--color-text)] hover:bg-[var(--color-surface-hover)]"
            >
              Browse
            </button>
            <button
              type="button"
              disabled={!parentDraft.trim()}
              onClick={() =>
                void runSave("Default parent folder", () =>
                  onSaveSetting("default_parent_dir", parentDraft.trim())
                )
              }
              className={saveButtonClass}
            >
              Save
            </button>
          </div>
        </label>
        <p className="text-[11px] text-[var(--color-muted)]">
          Default is <code className="font-mono">C:\wswift-projects</code>. Avoid OneDrive —
          syncing/locking there can break git, SwiftPM and WSL paths.
        </p>
      </section>

      {/* GitHub */}
      <section className="glass-card flex flex-col gap-3 p-5">
        <div className={sectionTitleClass}>
          <Cloud className="h-4 w-4 text-[var(--color-amber)]" aria-hidden="true" />
          <span>GitHub (Cloud Mac)</span>
        </div>
        {auth.authenticated ? (
          <p className="text-xs text-[var(--color-ok)]">
            Signed in as <strong>{auth.login}</strong>. Your token lives only in Windows
            Credential Manager — never in the database or logs.
          </p>
        ) : (
          <p className="text-xs text-[var(--color-muted)]">
            Not signed in. Add a token on the Cloud page.
          </p>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={!auth.authenticated}
            onClick={() =>
              void runSave("Sign out", () => onSignOutGithub())
            }
            className="inline-flex items-center gap-1 rounded-[var(--radius-button)] border border-[var(--color-border)] px-3 py-1.5 text-xs font-medium text-[var(--color-text)] hover:bg-[var(--color-surface-hover)] disabled:opacity-50"
          >
            <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Sign out</span>
          </button>
          <button
            type="button"
            onClick={() => void openExternalUrl("https://github.com/settings/tokens")}
            className="inline-flex items-center gap-1 rounded-[var(--radius-button)] border border-[var(--color-border)] px-3 py-1.5 text-xs font-medium text-[var(--color-text)] hover:bg-[var(--color-surface-hover)]"
          >
            <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Token scopes help</span>
          </button>
        </div>
        <p className="text-[11px] leading-relaxed text-[var(--color-muted)]">
          Create a fine-grained or classic token with <strong>repo</strong> (read/write contents,
          workflows/push) and <strong>workflow</strong> scopes so WSwift can push the workflow
          file and dispatch <code className="font-mono">macos-latest</code> builds.
        </p>
        <label className="flex flex-col gap-1 text-[11px] font-medium text-[var(--color-text)]">
          OAuth App client ID (enables “Sign in with GitHub” on the Cloud page)
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={oauthClientDraft}
              onChange={(e) => setOauthClientDraft(e.target.value)}
              placeholder="e.g. Ov23li…"
              aria-label="GitHub OAuth App client ID"
              className={`${inputClass} min-w-0 flex-1 font-mono`}
            />
            <button
              type="button"
              onClick={() =>
                void runSave("OAuth client ID", () =>
                  onSaveSetting("github_oauth_client_id", oauthClientDraft.trim())
                )
              }
              className={saveButtonClass}
            >
              Save
            </button>
          </div>
        </label>
        <p className="text-[11px] leading-relaxed text-[var(--color-muted)]">
          Create it at github.com/settings/developers → <strong>New OAuth App</strong>, enable
          “Device flow”, then paste the client ID here. It is public, not a secret.
        </p>
      </section>

      {/* Editor */}
      <section className="glass-card flex flex-col gap-3 p-5">
        <div className={sectionTitleClass}>
          <Type className="h-4 w-4 text-[var(--color-amber)]" aria-hidden="true" />
          <span>Quick Editor</span>
        </div>
        <div className="flex flex-wrap items-end gap-4">
          <label className="flex flex-col gap-1 text-[11px] font-medium text-[var(--color-text)]">
            Font size
            <select
              value={settings.editorFontSize}
              aria-label="Editor font size"
              onChange={(e) =>
                void runSave("Editor font size", () =>
                  onSaveSetting("editor_font_size", e.target.value)
                )
              }
              className={inputClass}
            >
              {FONT_SIZES.map((size) => (
                <option key={size} value={size}>
                  {size}px
                </option>
              ))}
            </select>
          </label>
          <label className="flex items-center gap-2 pb-1.5 text-xs text-[var(--color-text)]">
            <input
              type="checkbox"
              checked={wordWrap}
              onChange={(e) => {
                setWordWrap(e.target.checked);
                void runSave("Word wrap", () =>
                  onSaveSetting("editor_word_wrap", String(e.target.checked))
                );
              }}
              className="h-3.5 w-3.5 accent-[#F59E0B]"
            />
            <span>Word wrap</span>
          </label>
        </div>
      </section>

      {/* Appearance */}
      <section className="glass-card flex flex-col gap-3 p-5">
        <div className={sectionTitleClass}>
          <Monitor className="h-4 w-4 text-[var(--color-amber)]" aria-hidden="true" />
          <span>Appearance</span>
        </div>
        <label className="flex items-center gap-2 text-xs text-[var(--color-text)]">
          <input
            type="checkbox"
            checked={reduceMotion}
            onChange={(e) => {
              setReduceMotion(e.target.checked);
              void runSave("Reduce motion", () =>
                onSaveSetting("reduce_motion", String(e.target.checked))
              );
            }}
            className="h-3.5 w-3.5 accent-[#F59E0B]"
          />
          <span>Reduce motion (disable animations)</span>
        </label>
        <p className="text-[11px] text-[var(--color-muted)]">
          Your OS “reduce motion” preference is always respected too.
        </p>
        <label className="flex items-center gap-2 text-xs text-[var(--color-text)]">
          <input
            type="checkbox"
            checked={notifyBuild}
            onChange={(e) => {
              setNotifyBuild(e.target.checked);
              void runSave("Notifications", () =>
                onSaveSetting("notify_build_finished", String(e.target.checked))
              );
            }}
            className="h-3.5 w-3.5 accent-[#F59E0B]"
          />
          <span>Windows notification when a build finishes (only while WSwift is not focused)</span>
        </label>
      </section>

      {/* About */}
      <section className="glass-card flex flex-col gap-3 p-5">
        <div className={sectionTitleClass}>
          <Info className="h-4 w-4 text-[var(--color-amber)]" aria-hidden="true" />
          <span>About WSwift</span>
        </div>
        <p className="text-xs leading-relaxed text-[var(--color-muted)]">
          WSwift{version ? ` v${version}` : ""} — write Swift, ship iOS &amp; Windows apps, no
          Mac required. Built with Tauri v2, Rust, React 19 and TypeScript.
        </p>
        <p className="text-xs text-[var(--color-text)]">
          Made by <strong>JOJIN JOHN</strong>.
        </p>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={updateState === "checking" || installingUpdate}
            onClick={() => void handleCheckUpdates()}
            className="inline-flex items-center gap-1 rounded-[var(--radius-button)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-1.5 text-xs font-medium text-[var(--color-text)] hover:bg-[var(--color-surface-hover)] disabled:opacity-50"
          >
            {updateState === "checking" ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span>Check for updates</span>
          </button>
          {updateState === "available" && updateInfo && (
            <button
              type="button"
              disabled={installingUpdate}
              onClick={() => void handleInstallUpdate()}
              className="inline-flex items-center gap-1 rounded-[var(--radius-button)] bg-[var(--color-amber)] px-3 py-1.5 text-xs font-semibold text-[#0B0D11] hover:bg-[var(--color-orange)] disabled:opacity-50"
            >
              {installingUpdate ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>
                {installingUpdate
                  ? "Installing…"
                  : `Install v${updateInfo.version} & restart`}
              </span>
            </button>
          )}
          {updateState !== "idle" && (
            <span
              className={`text-[11px] ${
                updateState === "error"
                  ? "text-[var(--color-error)]"
                  : "text-[var(--color-muted)]"
              }`}
            >
              {updateStatusText(updateState, updateInfo, updateError)}
            </span>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => void openExternalUrl("https://github.com/jojin1709/WSwift")}
            className="rounded-[var(--radius-button)] border border-[var(--color-border)] px-3 py-1.5 text-xs font-medium text-[var(--color-text)] hover:bg-[var(--color-surface-hover)]"
          >
            GitHub repository
          </button>
          <button
            type="button"
            onClick={() => void openExternalUrl("https://github.com/sponsors/jojin1709")}
            className="rounded-[var(--radius-button)] border border-[var(--color-border)] px-3 py-1.5 text-xs font-medium text-[var(--color-text)] hover:bg-[var(--color-surface-hover)]"
          >
            Sponsor
          </button>
          <button
            type="button"
            onClick={() => void openExternalUrl("https://www.linkedin.com/in/jojin-john/")}
            className="rounded-[var(--radius-button)] border border-[var(--color-border)] px-3 py-1.5 text-xs font-medium text-[var(--color-text)] hover:bg-[var(--color-surface-hover)]"
          >
            LinkedIn
          </button>
          <button
            type="button"
            onClick={() =>
              void runSave("Logs folder", () => openLogsFolder(), "Logs folder opened.")
            }
            className="inline-flex items-center gap-1 rounded-[var(--radius-button)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-1.5 text-xs font-medium text-[var(--color-text)] hover:bg-[var(--color-surface-hover)]"
          >
            <FolderOpen className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Open logs folder</span>
          </button>
        </div>
        <p className="text-[11px] leading-relaxed text-[var(--color-muted)]">
          Independent project, not affiliated with Apple Inc. or Microsoft Corporation. iOS
          builds on Windows use xtool inside WSL2 (SwiftPM only); SwiftUI does not run natively
          on Windows.
        </p>
      </section>
    </div>
  );
}
