// SPDX-License-Identifier: AGPL-3.0-only
import { useEffect, useState } from "react";
import { AlertCircle, Check, Copy, Wrench } from "lucide-react";
import { translateError, type AppError, type TranslatedError } from "@/lib/tauri";

/** Builds the "Copy for AI help" bundle (title, cause, steps, raw output). */
export function buildAiHelpText(err: AppError, translated: TranslatedError | null): string {
  const title = translated?.title ?? err.message;
  const cause = translated?.cause ?? "";
  const steps = translated?.steps ?? err.steps;
  const raw = translated?.raw ?? err.raw;
  const lines = [`WSwift error: ${title}`, `Code: ${err.code}`];
  if (cause) lines.push(`Cause: ${cause}`);
  if (steps.length > 0) {
    lines.push("Fix steps:", ...steps.map((s, i) => `${i + 1}. ${s}`));
  }
  if (raw && raw.trim().length > 0) {
    lines.push("", "Raw output:", raw);
  }
  return lines.join("\n");
}

interface ErrorPanelProps {
  error: AppError;
  /** Optional one-click fix rendered next to the copy/show-raw buttons
   * (e.g. the OneDrive "Move project" helper). */
  action?: { label: string; onClick: () => void; busy?: boolean };
}

/**
 * "Fix it" panel: plain-English title + cause + numbered steps from the
 * Rust Error Translator, with a "Show raw" toggle and a
 * "Copy for AI help" button. Falls back to the raw AppError fields when
 * IPC is unavailable (browser preview / tests).
 */
export function ErrorPanel({ error, action }: ErrorPanelProps) {
  const [translated, setTranslated] = useState<TranslatedError | null>(null);
  const [showRaw, setShowRaw] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let active = true;
    setTranslated(null);
    setShowRaw(false);
    setCopied(false);
    translateError(error)
      .then((t) => {
        if (active) setTranslated(t);
      })
      .catch(() => {
        // Keep the fallback rendering from the AppError itself.
      });
    return () => {
      active = false;
    };
  }, [error]);

  const title = translated?.title ?? error.message;
  const cause = translated?.cause ?? error.message;
  const steps = translated?.steps ?? error.steps;
  const raw = translated?.raw ?? error.raw;

  const handleCopyForAi = async () => {
    try {
      await navigator.clipboard.writeText(buildAiHelpText(error, translated));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard API may be unavailable in restricted contexts
    }
  };

  return (
    <div
      role="alert"
      className="flex flex-col gap-2 rounded-[var(--radius-card)] border border-[var(--color-error)]/40 bg-[var(--color-error)]/10 p-3"
    >
      <div className="flex items-start gap-2">
        <AlertCircle
          className="mt-0.5 h-4 w-4 shrink-0 text-[var(--color-error)]"
          aria-hidden="true"
        />
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-1.5 text-xs font-semibold text-[var(--color-text)]">
            <Wrench className="h-3.5 w-3.5 text-[var(--color-amber)]" aria-hidden="true" />
            Fix it: {title}
          </p>
          {cause && cause !== title && (
            <p className="mt-1 text-[11px] leading-relaxed text-[var(--color-muted)]">
              {cause}
            </p>
          )}
          {steps.length > 0 && (
            <ol className="mt-1.5 list-decimal space-y-0.5 pl-4 text-[11px] leading-relaxed text-[var(--color-text)]">
              {steps.map((step, idx) => (
                <li key={`${idx}-${step}`}>{step}</li>
              ))}
            </ol>
          )}
        </div>
      </div>

      {raw && raw.trim().length > 0 && showRaw && (
        <pre className="max-h-48 overflow-auto whitespace-pre-wrap break-words rounded-[var(--radius-button)] border border-[var(--color-border)] bg-[var(--color-bg)] px-2.5 py-2 font-mono text-[11px] leading-relaxed text-[var(--color-text)]">
          {raw}
        </pre>
      )}

      <div className="flex items-center gap-2 pl-6">
        {raw && raw.trim().length > 0 && (
          <button
            type="button"
            onClick={() => setShowRaw((prev) => !prev)}
            aria-expanded={showRaw}
            className="rounded border border-[var(--color-border)] px-2 py-1 text-[11px] font-medium text-[var(--color-muted)] hover:bg-white/5 hover:text-[var(--color-text)]"
          >
            {showRaw ? "Hide raw" : "Show raw"}
          </button>
        )}
        <button
          type="button"
          onClick={() => void handleCopyForAi()}
          className="inline-flex items-center gap-1 rounded border border-[var(--color-border)] px-2 py-1 text-[11px] font-medium text-[var(--color-muted)] hover:bg-white/5 hover:text-[var(--color-text)]"
        >
          {copied ? (
            <Check className="h-3 w-3 text-[var(--color-ok)]" aria-hidden="true" />
          ) : (
            <Copy className="h-3 w-3" aria-hidden="true" />
          )}
          <span>{copied ? "Copied!" : "Copy for AI help"}</span>
        </button>
        {action && (
          <button
            type="button"
            disabled={action.busy}
            onClick={action.onClick}
            className="inline-flex items-center gap-1 rounded bg-[var(--color-amber)] px-2.5 py-1 text-[11px] font-semibold text-[#0B0D11] hover:bg-[var(--color-orange)] disabled:opacity-50"
          >
            <Wrench className="h-3 w-3" aria-hidden="true" />
            <span>{action.busy ? "Working…" : action.label}</span>
          </button>
        )}
      </div>
    </div>
  );
}
