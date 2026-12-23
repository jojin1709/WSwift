// SPDX-License-Identifier: AGPL-3.0-only
import { useState } from "react";
import {
  FolderPlus,
  Plus,
  FolderOpen,
  Code2,
  ExternalLink,
  Trash2,
  Check,
  Smartphone,
  Terminal,
  X,
  Loader2,
  AlertTriangle,
} from "lucide-react";
import {
  isAppError,
  pickFolder,
  type CreateProjectRequest,
  type Project,
  type ProjectKind,
} from "@/lib/tauri";

interface ProjectsPageProps {
  projects: Project[];
  defaultParentDir?: string;
  activeProjectId: string | null;
  targetDistro: string | null;
  onAddProject: (path: string) => Promise<void>;
  onCreateProject: (request: CreateProjectRequest) => Promise<void>;
  onSetActive: (id: string) => Promise<void>;
  onRemoveProject: (id: string) => Promise<void>;
  onOpenVsCode: (id: string) => Promise<void>;
  onOpenFolder: (id: string) => Promise<void>;
  onOpenEditor: (id: string) => void;
}

const PROJECT_NAME_RE = /^[A-Za-z][A-Za-z0-9_-]{0,47}$/;

/** True when any path segment is a OneDrive folder (`OneDrive`, `OneDrive - Personal`, ...). */
function isInsideOneDrive(path: string): boolean {
  const cleaned = path.replace(/^\\\\\?\\/, "").replace(/\//g, "\\").toLowerCase();
  return cleaned
    .split("\\")
    .some(
      (segment) =>
        segment === "onedrive" ||
        segment.startsWith("onedrive ") ||
        segment.startsWith("onedrive-")
    );
}

export function ProjectsPage({
  projects,
  defaultParentDir,
  activeProjectId,
  targetDistro,
  onAddProject,
  onCreateProject,
  onSetActive,
  onRemoveProject,
  onOpenVsCode,
  onOpenFolder,
  onOpenEditor,
}: ProjectsPageProps) {
  const [newOpen, setNewOpen] = useState(false);
  const [name, setName] = useState("");
  const [parentDir, setParentDir] = useState("");
  const [template, setTemplate] = useState<ProjectKind>("ios-xtool");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const nameValid = PROJECT_NAME_RE.test(name.trim());
  const canCreate = nameValid && parentDir.trim().length > 0 && !busy;

  const handleAddExisting = async () => {
    setError(null);
    try {
      const folder = await pickFolder("Select existing SwiftPM project folder");
      if (!folder) return;
      setBusy(true);
      await onAddProject(folder);
    } catch (err) {
      setError(
        isAppError(err) ? err.message : "Could not add that project folder."
      );
    } finally {
      setBusy(false);
    }
  };

  const handlePickParent = async () => {
    const folder = await pickFolder("Choose parent folder for new project");
    if (folder) setParentDir(folder);
  };

  const handleCreateSubmit = async () => {
    if (!canCreate) return;
    setError(null);
    setBusy(true);
    try {
      await onCreateProject({
        name: name.trim(),
        parentDir: parentDir.trim(),
        template,
      });
      setNewOpen(false);
      setName("");
    } catch (err) {
      setError(isAppError(err) ? err.message : "Could not create project.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-5">
      <div className="glass-card flex flex-wrap items-center justify-between gap-3 p-5">
        <div>
          <h1 className="text-base font-semibold tracking-tight text-[var(--color-text)]">
            Projects
          </h1>
          <p className="mt-0.5 text-xs text-[var(--color-muted)]">
            Manage SwiftPM iOS (<code className="font-mono">xtool</code>) and Windows console projects stored locally in SQLite.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleAddExisting()}
            className="inline-flex items-center gap-1.5 rounded-[var(--radius-button)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-1.5 text-xs font-medium text-[var(--color-text)] hover:bg-[var(--color-surface-hover)] disabled:opacity-50"
          >
            <FolderPlus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Add existing</span>
          </button>

          <button
            type="button"
            disabled={busy}
            onClick={() => {
              setError(null);
              setParentDir((prev) => prev || defaultParentDir || "");
              setNewOpen(true);
            }}
            className="amber-glow inline-flex items-center gap-1.5 rounded-[var(--radius-button)] bg-[var(--color-amber)] px-3.5 py-1.5 text-xs font-semibold text-[#0B0D11] hover:bg-[var(--color-orange)] disabled:opacity-60"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>New project</span>
          </button>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="flex items-start justify-between gap-2 rounded-[var(--radius-button)] border border-[var(--color-error)]/40 bg-[var(--color-error)]/10 px-4 py-2.5 text-xs text-[var(--color-error)]"
        >
          <span>{error}</span>
          <button
            type="button"
            onClick={() => setError(null)}
            aria-label="Dismiss error"
            className="rounded p-0.5 text-[var(--color-muted)] hover:bg-white/10 hover:text-[var(--color-text)]"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      )}

      {projects.length === 0 ? (
        <div className="glass-card flex flex-col items-center justify-center gap-2 p-10 text-center">
          <FolderOpen className="h-8 w-8 text-[var(--color-muted)]" aria-hidden="true" />
          <p className="text-sm font-medium text-[var(--color-text)]">No projects yet</p>
          <p className="max-w-sm text-xs text-[var(--color-muted)]">
            Create a new iOS SwiftUI app (<code className="font-mono">xtool</code>) or Windows Swift package, or add an existing folder with a <code className="font-mono">Package.swift</code>.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {projects.map((project) => {
            const isActive = project.id === activeProjectId;
            return (
              <article
                key={project.id}
                className={`glass-card flex flex-col gap-3 p-4 ${
                  isActive ? "border-[var(--color-amber)]/50" : ""
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      {project.kind === "ios-xtool" ? (
                        <Smartphone
                          className="h-4 w-4 shrink-0 text-[var(--color-amber)]"
                          aria-hidden="true"
                        />
                      ) : (
                        <Terminal
                          className="h-4 w-4 shrink-0 text-[var(--color-info)]"
                          aria-hidden="true"
                        />
                      )}
                      <h2 className="truncate text-sm font-semibold text-[var(--color-text)]">
                        {project.name}
                      </h2>
                      <span className="shrink-0 rounded bg-white/5 px-1.5 py-0.5 font-mono text-[10px] text-[var(--color-muted)]">
                        {project.kind}
                      </span>
                    </div>
                    <p
                      className="mt-1 truncate font-mono text-[11px] text-[var(--color-muted)]"
                      title={project.path}
                    >
                      {project.path}
                    </p>
                    {isInsideOneDrive(project.path) && (
                      <p
                        role="alert"
                        className="mt-2 flex items-start gap-1.5 rounded-[var(--radius-button)] border border-[var(--color-warn)]/40 bg-[var(--color-warn)]/10 px-2.5 py-2 text-[11px] leading-relaxed text-[var(--color-warn)]"
                      >
                        <AlertTriangle
                          className="mt-0.5 h-3.5 w-3.5 shrink-0"
                          aria-hidden="true"
                        />
                        <span>
                          This project is inside OneDrive. Syncing and file
                          locking there can break git, SwiftPM and WSL paths.
                          Move it to{" "}
                          <code className="font-mono">C:\wswift-projects</code>{" "}
                          (or another local folder outside OneDrive), then
                          remove and re-add it here.
                        </span>
                      </p>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => void onRemoveProject(project.id)}
                    aria-label={`Remove ${project.name}`}
                    title="Remove from WSwift (keeps files on disk)"
                    className="rounded p-1 text-[var(--color-muted)] hover:bg-[var(--color-error)]/15 hover:text-[var(--color-error)]"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void onSetActive(project.id)}
                    className={`inline-flex items-center gap-1 rounded-[var(--radius-button)] px-2.5 py-1 text-[11px] font-medium ${
                      isActive
                        ? "bg-[var(--color-amber)]/15 text-[var(--color-amber)]"
                        : "border border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-text)] hover:bg-[var(--color-surface-hover)]"
                    }`}
                  >
                    {isActive && <Check className="h-3 w-3" aria-hidden="true" />}
                    <span>{isActive ? "Active" : "Set active"}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => onOpenEditor(project.id)}
                    className="inline-flex items-center gap-1 rounded-[var(--radius-button)] border border-[var(--color-border)] bg-[var(--color-surface)] px-2.5 py-1 text-[11px] font-medium text-[var(--color-text)] hover:bg-[var(--color-surface-hover)]"
                  >
                    <Code2 className="h-3 w-3" aria-hidden="true" />
                    <span>Quick editor</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => void onOpenVsCode(project.id)}
                    className="inline-flex items-center gap-1 rounded-[var(--radius-button)] border border-[var(--color-border)] bg-[var(--color-surface)] px-2.5 py-1 text-[11px] font-medium text-[var(--color-text)] hover:bg-[var(--color-surface-hover)]"
                  >
                    <ExternalLink className="h-3 w-3" aria-hidden="true" />
                    <span>VS Code</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => void onOpenFolder(project.id)}
                    className="inline-flex items-center gap-1 rounded-[var(--radius-button)] border border-[var(--color-border)] bg-[var(--color-surface)] px-2.5 py-1 text-[11px] font-medium text-[var(--color-text)] hover:bg-[var(--color-surface-hover)]"
                  >
                    <FolderOpen className="h-3 w-3" aria-hidden="true" />
                    <span>Folder</span>
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* New Project Modal */}
      {newOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Create new Swift project"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
        >
          <div className="glass-card flex w-full max-w-lg flex-col gap-4 bg-[#0F1218] p-5">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-[var(--color-text)]">
                New Swift Project
              </h2>
              <button
                type="button"
                onClick={() => setNewOpen(false)}
                aria-label="Close new project dialog"
                className="rounded p-1 text-[var(--color-muted)] hover:bg-[var(--color-surface-hover)] hover:text-[var(--color-text)]"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="flex flex-col gap-1.5">
              <label className="text-[11px] font-medium text-[var(--color-text)]">
                Template
              </label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setTemplate("ios-xtool")}
                  className={`flex flex-col items-start gap-1 rounded-[var(--radius-button)] border p-3 text-left text-xs ${
                    template === "ios-xtool"
                      ? "border-[var(--color-amber)]/50 bg-[var(--color-amber)]/10 text-[var(--color-text)]"
                      : "border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-muted)] hover:text-[var(--color-text)]"
                  }`}
                >
                  <span className="font-semibold">iOS SwiftUI app</span>
                  <span className="text-[11px] text-[var(--color-muted)]">
                    xtool new {targetDistro ? `(${targetDistro})` : "(needs WSL)"}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setTemplate("swift-package")}
                  className={`flex flex-col items-start gap-1 rounded-[var(--radius-button)] border p-3 text-left text-xs ${
                    template === "swift-package"
                      ? "border-[var(--color-amber)]/50 bg-[var(--color-amber)]/10 text-[var(--color-text)]"
                      : "border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-muted)] hover:text-[var(--color-text)]"
                  }`}
                >
                  <span className="font-semibold">Windows console app</span>
                  <span className="text-[11px] text-[var(--color-muted)]">
                    swift package init (plain Swift)
                  </span>
                </button>
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="new-project-name"
                className="text-[11px] font-medium text-[var(--color-text)]"
              >
                Project name
              </label>
              <input
                id="new-project-name"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. HelloSwift"
                className="rounded-[var(--radius-button)] border border-[var(--color-border)] bg-[var(--color-bg)] px-3 py-1.5 font-mono text-xs text-[var(--color-text)]"
              />
              {name.length > 0 && !nameValid && (
                <p className="text-[11px] text-[var(--color-warn)]">
                  Start with a letter; use only letters, digits, _ or - (max 48 chars).
                </p>
              )}
            </div>

            <div className="flex flex-col gap-1.5">
              <label className="text-[11px] font-medium text-[var(--color-text)]">
                Parent folder
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  readOnly
                  value={parentDir}
                  placeholder="Choose a folder..."
                  className="flex-1 rounded-[var(--radius-button)] border border-[var(--color-border)] bg-[var(--color-bg)] px-3 py-1.5 font-mono text-xs text-[var(--color-text)]"
                />
                <button
                  type="button"
                  onClick={() => void handlePickParent()}
                  className="rounded-[var(--radius-button)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-1.5 text-xs font-medium text-[var(--color-text)] hover:bg-[var(--color-surface-hover)]"
                >
                  Browse
                </button>
              </div>
              {parentDir.trim().length > 0 && isInsideOneDrive(parentDir) && (
                <p
                  role="alert"
                  className="flex items-start gap-1.5 text-[11px] leading-relaxed text-[var(--color-warn)]"
                >
                  <AlertTriangle
                    className="mt-0.5 h-3.5 w-3.5 shrink-0"
                    aria-hidden="true"
                  />
                  <span>
                    That folder is inside OneDrive, which can break git,
                    SwiftPM and WSL builds. Pick a local folder instead,
                    recommended:{" "}
                    <code className="font-mono">C:\wswift-projects</code>.
                  </span>
                </p>
              )}
            </div>

            {error && (
              <p className="text-[11px] text-[var(--color-error)]">{error}</p>
            )}

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setNewOpen(false)}
                className="rounded-[var(--radius-button)] border border-[var(--color-border)] px-3 py-1.5 text-xs font-medium text-[var(--color-muted)] hover:text-[var(--color-text)]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!canCreate}
                onClick={() => void handleCreateSubmit()}
                className="inline-flex items-center gap-1.5 rounded-[var(--radius-button)] bg-[var(--color-amber)] px-3.5 py-1.5 text-xs font-semibold text-[#0B0D11] hover:bg-[var(--color-orange)] disabled:opacity-50"
              >
                {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
                <span>Create project</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
