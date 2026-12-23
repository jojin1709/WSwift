// SPDX-License-Identifier: AGPL-3.0-only
import { useCallback, useEffect, useRef, useState } from "react";
import Editor, { loader } from "@monaco-editor/react";
import * as monaco from "monaco-editor";
import { Save, FileCode2, Loader2, RefreshCw } from "lucide-react";
import {
  clearEditorDraft,
  isAppError,
  listProjectFiles,
  loadEditorDraft,
  readProjectFile,
  saveEditorDraft,
  writeProjectFile,
  type Project,
  type ProjectFileEntry,
} from "@/lib/tauri";

// Bundle Monaco locally so strict CSP (no remote scripts) is always respected.
loader.config({ monaco });

interface QuickEditorProps {
  project: Project | null;
  fontSize?: number;
  wordWrap?: boolean;
  /** Request from the Problems list: open this file and reveal the line. */
  openRequest?: { path: string; line: number } | null;
}

function normalizePath(path: string): string {
  return path.replace(/\//g, "\\").toLowerCase();
}

function languageForFile(name: string): string {
  const lower = name.toLowerCase();
  if (lower.endsWith(".swift")) return "swift";
  if (lower.endsWith(".json")) return "json";
  if (lower.endsWith(".yml") || lower.endsWith(".yaml")) return "yaml";
  if (lower.endsWith(".md")) return "markdown";
  return "plaintext";
}

export function QuickEditor({
  project,
  fontSize = 13,
  wordWrap = false,
  openRequest,
}: QuickEditorProps) {
  const [files, setFiles] = useState<ProjectFileEntry[]>([]);
  const [selectedFile, setSelectedFile] = useState<ProjectFileEntry | null>(null);
  const [content, setContent] = useState("");
  const [savedContent, setSavedContent] = useState("");
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [draftRestoreContent, setDraftRestoreContent] = useState<string | null>(null);
  const editorRef = useRef<monaco.editor.IStandaloneCodeEditor | null>(null);
  const pendingRevealLineRef = useRef<number | null>(null);

  const isDirty = selectedFile !== null && content !== savedContent;

  const applyLoadedFile = useCallback(
    async (entry: ProjectFileEntry, text: string) => {
      setSelectedFile(entry);
      setContent(text);
      setSavedContent(text);
      setDraftRestoreContent(null);
      if (!project) return;
      try {
        const draft = await loadEditorDraft(project.id, entry.path);
        if (draft !== null && draft !== text) {
          setDraftRestoreContent(draft);
        }
      } catch {
        // Draft restore is best-effort (unavailable outside Tauri runtime).
      }
    },
    [project]
  );

  const refreshFiles = useCallback(async () => {
    if (!project) {
      setFiles([]);
      setSelectedFile(null);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const list = await listProjectFiles(project.id);
      setFiles(list);
      if (list.length > 0 && !selectedFile) {
        const preferred =
          list.find((f) => f.name.endsWith(".swift")) ?? list[0];
        const text = await readProjectFile(project.id, preferred.path);
        await applyLoadedFile(preferred, text);
      }
    } catch (err) {
      setError(isAppError(err) ? err.message : "Could not list project files.");
    } finally {
      setLoading(false);
    }
  }, [project, selectedFile]);

  useEffect(() => {
    setSelectedFile(null);
    setContent("");
    setSavedContent("");
    setDraftRestoreContent(null);
    void refreshFiles();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project?.id]);

  const handleOpenFile = async (entry: ProjectFileEntry) => {
    if (!project) return;
    // Flush a pending draft for the file we're leaving before switching.
    if (isDirty && selectedFile) {
      try {
        await saveEditorDraft(project.id, selectedFile.path, content);
      } catch {
        // Best-effort; the autosave timer may already have saved it.
      }
    }
    setLoading(true);
    setError(null);
    try {
      const text = await readProjectFile(project.id, entry.path);
      await applyLoadedFile(entry, text);
    } catch (err) {
      setError(isAppError(err) ? err.message : "Could not read file.");
    } finally {
      setLoading(false);
    }
  };

  const handleSave = useCallback(async () => {
    if (!project || !selectedFile || saving) return;
    setSaving(true);
    setError(null);
    try {
      await writeProjectFile(project.id, selectedFile.path, content);
      setSavedContent(content);
      setDraftRestoreContent(null);
      void clearEditorDraft(project.id, selectedFile.path).catch(() => {});
    } catch (err) {
      setError(isAppError(err) ? err.message : "Could not save file.");
    } finally {
      setSaving(false);
    }
  }, [project, selectedFile, content, saving]);

  // Problems list -> open the requested file and reveal its line.
  useEffect(() => {
    if (!openRequest) return;
    const entry = files.find(
      (f) => normalizePath(f.path) === normalizePath(openRequest.path)
    );
    if (!entry) {
      setError(`File from the problem list isn't in this project: ${openRequest.path}`);
      return;
    }
    pendingRevealLineRef.current = openRequest.line;
    void handleOpenFile(entry);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openRequest, files]);

  // Reveal the pending line once the file content is loaded into Monaco.
  useEffect(() => {
    const editor = editorRef.current;
    const line = pendingRevealLineRef.current;
    if (!editor || line === null) return;
    pendingRevealLineRef.current = null;
    editor.revealLineInCenter(line);
    editor.setPosition({ lineNumber: line, column: 1 });
    editor.focus();
  }, [content, selectedFile]);

  // Crash safety: autosave a dirty draft to the app-data drafts folder
  // (never into the project) a few seconds after the last edit.
  useEffect(() => {
    if (!project || !selectedFile || !isDirty) return;
    const timer = window.setTimeout(() => {
      void saveEditorDraft(project.id, selectedFile.path, content).catch(() => {});
    }, 3000);
    return () => window.clearTimeout(timer);
  }, [content, isDirty, project, selectedFile]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") {
        event.preventDefault();
        void handleSave();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [handleSave]);

  if (!project) {
    return (
      <div className="glass-card flex h-full flex-col items-center justify-center gap-2 p-8 text-center">
        <FileCode2 className="h-8 w-8 text-[var(--color-muted)]" aria-hidden="true" />
        <p className="text-sm font-medium text-[var(--color-text)]">
          No active project selected
        </p>
        <p className="text-xs text-[var(--color-muted)]">
          Open the Projects tab to create or select a SwiftPM project first.
        </p>
      </div>
    );
  }

  return (
    <div className="glass-card flex h-full min-h-0 overflow-hidden">
      {/* File list sidebar */}
      <div className="flex w-56 shrink-0 flex-col border-r border-[var(--color-border)] bg-black/20">
        <div className="flex items-center justify-between border-b border-[var(--color-border)] px-3 py-2">
          <span className="truncate text-xs font-semibold text-[var(--color-text)]">
            {project.name}
          </span>
          <button
            type="button"
            onClick={() => void refreshFiles()}
            aria-label="Refresh project files"
            className="rounded p-1 text-[var(--color-muted)] hover:bg-[var(--color-surface-hover)] hover:text-[var(--color-text)]"
          >
            <RefreshCw className="h-3 w-3" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-1.5">
          {files.map((file) => {
            const active = selectedFile?.path === file.path;
            return (
              <button
                key={file.path}
                type="button"
                onClick={() => void handleOpenFile(file)}
                title={file.relativePath}
                className={`flex w-full items-center gap-1.5 rounded px-2 py-1 text-left font-mono text-[11px] ${
                  active
                    ? "bg-[var(--color-amber)]/15 text-[var(--color-amber)]"
                    : "text-[var(--color-muted)] hover:bg-[var(--color-surface-hover)] hover:text-[var(--color-text)]"
                }`}
              >
                <FileCode2 className="h-3 w-3 shrink-0" aria-hidden="true" />
                <span className="truncate">{file.relativePath}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Editor pane */}
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex h-9 shrink-0 items-center justify-between border-b border-[var(--color-border)] px-3">
          <div className="flex items-center gap-2 font-mono text-xs text-[var(--color-text)]">
            <span>{selectedFile?.relativePath ?? "Select a file"}</span>
            {isDirty && (
              <span
                className="h-2 w-2 rounded-full bg-[var(--color-amber)]"
                title="Unsaved changes"
              />
            )}
          </div>

          <button
            type="button"
            disabled={!isDirty || saving}
            onClick={() => void handleSave()}
            className="inline-flex items-center gap-1.5 rounded-[var(--radius-button)] bg-[var(--color-amber)] px-2.5 py-1 text-[11px] font-semibold text-[#0B0D11] hover:bg-[var(--color-orange)] disabled:opacity-40"
          >
            {saving ? (
              <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
            ) : (
              <Save className="h-3 w-3" aria-hidden="true" />
            )}
            <span>Save (Ctrl+S)</span>
          </button>
        </div>

        {draftRestoreContent !== null && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--color-amber)]/40 bg-[var(--color-amber)]/10 px-3 py-1.5 text-xs text-[var(--color-text)]">
            <span>Restore unsaved changes from last session?</span>
            <span className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setContent(draftRestoreContent);
                  setDraftRestoreContent(null);
                }}
                className="rounded-[var(--radius-button)] bg-[var(--color-amber)] px-2.5 py-1 text-[11px] font-semibold text-[#0B0D11] hover:bg-[var(--color-orange)]"
              >
                Restore unsaved changes
              </button>
              <button
                type="button"
                onClick={() => {
                  setDraftRestoreContent(null);
                  if (project && selectedFile) {
                    void clearEditorDraft(project.id, selectedFile.path).catch(() => {});
                  }
                }}
                className="rounded-[var(--radius-button)] border border-[var(--color-border)] px-2.5 py-1 text-[11px] font-medium text-[var(--color-muted)] hover:bg-white/10 hover:text-[var(--color-text)]"
              >
                Discard
              </button>
            </span>
          </div>
        )}

        {error && (
          <div className="border-b border-[var(--color-error)]/40 bg-[var(--color-error)]/10 px-3 py-1.5 text-xs text-[var(--color-error)]">
            {error}
          </div>
        )}

        <div className="min-h-0 flex-1">
          {loading && !selectedFile ? (
            <div className="flex h-full items-center justify-center text-xs text-[var(--color-muted)]">
              <Loader2 className="mr-2 h-4 w-4 animate-spin text-[var(--color-amber)]" />
              Loading...
            </div>
          ) : selectedFile ? (
            <Editor
              height="100%"
              language={languageForFile(selectedFile.name)}
              theme="vs-dark"
              value={content}
              onMount={(editor) => {
                editorRef.current = editor;
              }}
              onChange={(value) => setContent(value ?? "")}
              options={{
                fontFamily:
                  '"JetBrains Mono", "Cascadia Code", Consolas, ui-monospace, monospace',
                fontSize,
                wordWrap: wordWrap ? "on" : "off",
                minimap: { enabled: false },
                scrollBeyondLastLine: false,
                automaticLayout: true,
              }}
            />
          ) : (
            <div className="flex h-full items-center justify-center text-xs text-[var(--color-muted)]">
              Select a file from the left panel to edit.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
