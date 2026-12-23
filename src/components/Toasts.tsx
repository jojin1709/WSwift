// SPDX-License-Identifier: AGPL-3.0-only
import { useEffect } from "react";
import { AlertCircle, CheckCircle2, Info, X } from "lucide-react";

export type ToastKind = "success" | "error" | "info";

export interface ToastItem {
  id: string;
  kind: ToastKind;
  title: string;
  message?: string | null;
  actionLabel?: string;
  onAction?: () => void;
}

const AUTO_DISMISS_MS = 4000;

function ToastCard({
  toast,
  onDismiss,
}: {
  toast: ToastItem;
  onDismiss: (id: string) => void;
}) {
  useEffect(() => {
    if (toast.kind === "error") return; // errors persist until dismissed
    const timer = window.setTimeout(() => onDismiss(toast.id), AUTO_DISMISS_MS);
    return () => window.clearTimeout(timer);
  }, [toast.id, toast.kind, onDismiss]);

  const Icon = toast.kind === "success" ? CheckCircle2 : toast.kind === "error" ? AlertCircle : Info;
  const iconColor =
    toast.kind === "success"
      ? "text-[var(--color-ok)]"
      : toast.kind === "error"
        ? "text-[var(--color-error)]"
        : "text-[var(--color-info)]";
  const borderColor =
    toast.kind === "success"
      ? "border-[var(--color-ok)]/40"
      : toast.kind === "error"
        ? "border-[var(--color-error)]/40"
        : "border-[var(--color-info)]/40";

  return (
    <div
      role={toast.kind === "error" ? "alert" : "status"}
      className={`pointer-events-auto flex items-start gap-2 rounded-[var(--radius-card)] border ${borderColor} bg-[#0F1218]/95 p-3 shadow-xl backdrop-blur-xl`}
    >
      <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${iconColor}`} aria-hidden="true" />
      <div className="min-w-0 flex-1">
        <p className="text-xs font-semibold text-[var(--color-text)]">{toast.title}</p>
        {toast.message && (
          <p className="mt-0.5 max-h-32 overflow-y-auto whitespace-pre-wrap break-words text-[11px] leading-relaxed text-[var(--color-muted)]">
            {toast.message}
          </p>
        )}
        {toast.actionLabel && toast.onAction && (
          <button
            type="button"
            onClick={() => {
              toast.onAction?.();
              onDismiss(toast.id);
            }}
            className="mt-1.5 rounded-[var(--radius-button)] bg-[var(--color-amber)] px-2.5 py-1 text-[11px] font-semibold text-[#0B0D11] hover:bg-[var(--color-orange)]"
          >
            {toast.actionLabel}
          </button>
        )}
      </div>
      <button
        type="button"
        onClick={() => onDismiss(toast.id)}
        aria-label="Dismiss notification"
        className="shrink-0 rounded p-0.5 text-[var(--color-muted)] hover:bg-white/10 hover:text-[var(--color-text)]"
      >
        <X className="h-3.5 w-3.5" aria-hidden="true" />
      </button>
    </div>
  );
}

export function Toasts({
  toasts,
  onDismiss,
}: {
  toasts: ToastItem[];
  onDismiss: (id: string) => void;
}) {
  if (toasts.length === 0) return null;
  return (
    <div
      aria-label="Notifications"
      className="pointer-events-none fixed right-4 bottom-4 z-[70] flex w-80 max-w-[calc(100vw-2rem)] flex-col gap-2"
    >
      {toasts.map((toast) => (
        <ToastCard key={toast.id} toast={toast} onDismiss={onDismiss} />
      ))}
    </div>
  );
}
