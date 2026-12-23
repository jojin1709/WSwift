import { useEffect, useState } from "react";
import {
  AlertCircle,
  Camera,
  CheckCircle2,
  ExternalLink,
  FolderOpen,
  Info,
  Loader2,
  Play,
  Square,
} from "lucide-react";
import {
  readPreviewAsset,
  type AppError,
  type CloudRunStatus,
  type GitHubAuthStatus,
  type PreviewArtifactResult,
  type Project,
} from "@/lib/tauri";
import { ErrorPanel } from "@/components/ErrorPanel";

interface PreviewPageProps {
  project: Project | null;
  auth: GitHubAuthStatus;
  building: boolean;
  run: CloudRunStatus | null;
  artifact: PreviewArtifactResult | null;
  error: AppError | null;
  statusMessage: string | null;
  canPreview: boolean;
  disabledReason: string | null;
  history: PreviewArtifactResult[];
  onSelectPreview: (entry: PreviewArtifactResult) => void;
  onStartPreview: () => void;
  onCancelPreview: () => void;
  onOpenFolder: (projectId: string) => void;
  onOpenUrl: (url: string) => void;
}

function shortSha(sha: string | null): string {
  return sha ? sha.slice(0, 7) : "unknown";
}

function formatWhen(value: string | null, fallbackUnix?: number): string {
  if (value) {
    const parsed = new Date(value);
    if (!Number.isNaN(parsed.getTime())) return parsed.toLocaleString();
  }
  if (fallbackUnix) return new Date(fallbackUnix * 1000).toLocaleString();
  return "unknown time";
}

/**
 * Cloud Preview: iPhone Simulator screenshots + short video recorded on a
 * GitHub macOS runner, downloaded into `<project>/build/preview/` and shown
 * in-app (images/video as data: URLs, allowed by the strict CSP).
 */
export function PreviewPage({
  project,
  auth,
  building,
  run,
  artifact,
  error,
  statusMessage,
  canPreview,
  disabledReason,
  history,
  onSelectPreview,
  onStartPreview,
  onCancelPreview,
  onOpenFolder,
  onOpenUrl,
}: PreviewPageProps) {
  const [screenshots, setScreenshots] = useState<string[]>([]);
  const [videos, setVideos] = useState<string[]>([]);
  const [assetError, setAssetError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setScreenshots([]);
    setVideos([]);
    setAssetError(null);
    if (!project || !artifact) return;
    const load = async () => {
      try {
        const shotUrls = await Promise.all(
          artifact.screenshots.map((path) => readPreviewAsset(project.id, path))
        );
        const videoUrls = await Promise.all(
          artifact.videos.map((path) => readPreviewAsset(project.id, path))
        );
        if (active) {
          setScreenshots(shotUrls);
          setVideos(videoUrls);
        }
      } catch (err) {
        if (active) {
          setAssetError(
            err instanceof Error ? err.message : "Could not load preview media."
          );
        }
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, [artifact, project]);

  return (
    <div className="flex flex-col gap-5">
      <div className="glass-card flex flex-wrap items-center justify-between gap-3 p-5">
        <div className="flex items-center gap-2.5">
          <Camera className="h-5 w-5 text-[var(--color-amber)]" aria-hidden="true" />
          <div>
            <h1 className="text-base font-semibold text-[var(--color-text)]">
              Cloud Preview
            </h1>
            <p className="text-xs text-[var(--color-muted)]">
              Builds your app on an iPhone Simulator on GitHub's macOS runner and
              records screenshots + a short video.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {building && (
            <button
              type="button"
              onClick={onCancelPreview}
              className="inline-flex items-center gap-1.5 rounded-[var(--radius-button)] border border-[var(--color-error)]/50 bg-[var(--color-error)]/10 px-3 py-2 text-xs font-semibold text-[var(--color-error)] hover:bg-[var(--color-error)]/20"
            >
              <Square className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Cancel preview</span>
            </button>
          )}
          <button
            type="button"
            disabled={!canPreview || building}
            onClick={onStartPreview}
            title={disabledReason ?? undefined}
            className="amber-glow inline-flex items-center gap-1.5 rounded-[var(--radius-button)] bg-[var(--color-amber)] px-4 py-2 text-xs font-semibold text-[#0B0D11] hover:bg-[var(--color-orange)] disabled:opacity-50"
          >
            {building ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <Play className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span>{building ? "Previewing..." : "Preview in cloud"}</span>
          </button>
        </div>
      </div>

      <div className="flex items-start gap-2 rounded-[var(--radius-card)] border border-[var(--color-info)]/30 bg-[var(--color-info)]/10 p-3 text-xs text-[var(--color-text)]">
        <Info
          className="mt-0.5 h-4 w-4 shrink-0 text-[var(--color-info)]"
          aria-hidden="true"
        />
        <span>
          Runs on a <code className="font-mono">macos-latest</code> runner. Private
          repos use a <strong>10x macOS minute multiplier</strong> (a 3-minute
          preview ≈ 30 billed minutes); public repos are free. The preview is an
          unsigned simulator build — it never touches your iPhone.
        </span>
      </div>

      {error && <ErrorPanel error={error} />}
      {statusMessage && (
        <p className="max-h-64 overflow-auto whitespace-pre-wrap break-words font-mono text-[11px] leading-relaxed text-[var(--color-amber)]">
          {statusMessage}
        </p>
      )}

      {run && (
        <section className="glass-card flex flex-col gap-3 p-5">
          <div className="flex items-center justify-between text-xs">
            <div className="flex items-center gap-2 font-semibold text-[var(--color-text)]">
              <span>Run #{run.runId}</span>
              <span className="rounded bg-white/5 px-2 py-0.5 font-mono text-[10px] text-[var(--color-amber)]">
                {run.conclusion ?? run.status}
              </span>
            </div>
            {run.htmlUrl && (
              <button
                type="button"
                onClick={() => onOpenUrl(run.htmlUrl)}
                className="inline-flex items-center gap-1 text-[11px] text-[var(--color-info)] hover:underline"
              >
                <ExternalLink className="h-3 w-3" aria-hidden="true" />
                <span>View on GitHub</span>
              </button>
            )}
          </div>
          {run.steps.length > 0 && (
            <ul className="flex flex-col gap-1 font-mono text-[11px]">
              {run.steps.map((st, idx) => (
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
        </section>
      )}

      {artifact && project && (
        <section className="glass-card flex flex-col gap-3 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-[var(--color-text)]">
              Preview from <span className="font-mono">{artifact.artifactName}</span>
            </h2>
            <button
              type="button"
              onClick={() => onOpenFolder(project.id)}
              className="inline-flex items-center gap-1 rounded border border-[var(--color-border)] px-2.5 py-1 text-[11px] font-medium text-[var(--color-text)] hover:bg-[var(--color-surface-hover)]"
            >
              <FolderOpen className="h-3 w-3" aria-hidden="true" />
              <span>Open preview folder</span>
            </button>
          </div>
          <p className="text-[11px] text-[var(--color-muted)]">
            Commit{" "}
            <span className="font-mono text-[var(--color-text)]">
              {shortSha(artifact.metadata.commitSha)}
            </span>{" "}
            · run {formatWhen(artifact.metadata.createdAt)} · downloaded{" "}
            {formatWhen(null, artifact.metadata.downloadedAt)}
          </p>
          <p className="font-mono text-[11px] text-[var(--color-muted)]">
            {artifact.outputDir}
          </p>
          {assetError && (
            <p className="text-[11px] text-[var(--color-error)]">{assetError}</p>
          )}
          {screenshots.map((src, idx) => (
            <img
              key={`shot-${idx}`}
              src={src}
              alt={`Simulator screenshot ${idx + 1}`}
              className="max-h-[480px] w-auto self-start rounded-[var(--radius-card)] border border-[var(--color-border)]"
            />
          ))}
          {videos.map((src, idx) => (
            <video
              key={`video-${idx}`}
              src={src}
              controls
              className="max-h-[480px] w-auto self-start rounded-[var(--radius-card)] border border-[var(--color-border)]"
            />
          ))}
          {artifact.screenshots.length === 0 && artifact.videos.length === 0 && (
            <p className="text-xs text-[var(--color-muted)]">
              The artifact contained no images or videos.
            </p>
          )}
        </section>
      )}

      {history.length > 0 && project && (
        <section className="glass-card flex flex-col gap-2 p-5">
          <h2 className="text-sm font-semibold text-[var(--color-text)]">
            Last previews (kept: {history.length}/5)
          </h2>
          <div className="flex flex-wrap gap-2">
            {history.map((entry) => {
              const selected = artifact?.metadata.runId === entry.metadata.runId;
              return (
                <button
                  key={entry.metadata.runId}
                  type="button"
                  onClick={() => onSelectPreview(entry)}
                  className={`rounded-[var(--radius-button)] border px-2.5 py-1.5 text-left font-mono text-[11px] ${
                    selected
                      ? "border-[var(--color-amber)]/50 bg-[var(--color-amber)]/10 text-[var(--color-amber)]"
                      : "border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-muted)] hover:text-[var(--color-text)]"
                  }`}
                >
                  #{entry.metadata.runId} · {shortSha(entry.metadata.commitSha)} ·{" "}
                  {formatWhen(entry.metadata.createdAt, entry.metadata.downloadedAt)}
                </button>
              );
            })}
          </div>
          <p className="text-[11px] text-[var(--color-muted)]">
            Older previews are deleted automatically once a sixth one is downloaded.
          </p>
        </section>
      )}

      {!artifact && !building && !run && history.length === 0 && (
        <div className="glass-card flex flex-col items-center justify-center gap-2 p-10 text-center">
          <Camera className="h-8 w-8 text-[var(--color-muted)]" aria-hidden="true" />
          <p className="text-sm font-medium text-[var(--color-text)]">No preview yet</p>
          <p className="max-w-md text-xs text-[var(--color-muted)]">
            {project
              ? "Click Preview in cloud to build your app on the iPhone Simulator and capture screenshots + a short video."
              : "Select a project first (Projects page)."}
            {!auth.authenticated && project
              ? " You also need a saved GitHub token (Cloud page)."
              : ""}
          </p>
        </div>
      )}
    </div>
  );
}
