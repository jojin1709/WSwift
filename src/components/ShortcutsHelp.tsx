// SPDX-License-Identifier: AGPL-3.0-only
import { useEffect } from "react";
import { Keyboard, X } from "lucide-react";

const SHORTCUTS: { keys: string; action: string }[] = [
  { keys: "Ctrl+K", action: "Open command palette" },
  { keys: "Ctrl+`", action: "Toggle bottom log drawer" },
  { keys: "Ctrl+B", action: "Toggle right status sidebar" },
  { keys: "Ctrl+S", action: "Save current file (Quick Editor)" },
  { keys: "↑ / ↓", action: "Navigate commands (in the palette)" },
  { keys: "Enter", action: "Run highlighted command (in the palette)" },
  { keys: "Esc", action: "Close palette / dialogs" },
  { keys: "?", action: "Show this shortcuts help" },
];

export function ShortcutsHelp({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Keyboard shortcuts"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      onMouseDown={onClose}
    >
      <div
        className="glass-card flex w-full max-w-md flex-col gap-3 bg-[#0F1218] p-5"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <h2 className="flex items-center gap-2 text-sm font-semibold text-[var(--color-text)]">
            <Keyboard className="h-4 w-4 text-[var(--color-amber)]" aria-hidden="true" />
            Keyboard shortcuts
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close shortcuts help"
            className="rounded p-1 text-[var(--color-muted)] hover:bg-white/10 hover:text-[var(--color-text)]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <ul className="flex flex-col gap-1">
          {SHORTCUTS.map((shortcut) => (
            <li
              key={shortcut.keys}
              className="flex items-center justify-between gap-3 rounded-[var(--radius-button)] px-2 py-1.5 text-xs odd:bg-white/[0.03]"
            >
              <span className="text-[var(--color-text)]">{shortcut.action}</span>
              <kbd className="shrink-0 rounded border border-[var(--color-border)] bg-black/30 px-2 py-0.5 font-mono text-[11px] text-[var(--color-amber)]">
                {shortcut.keys}
              </kbd>
            </li>
          ))}
        </ul>

        <p className="text-[11px] text-[var(--color-muted)]">
          Press <kbd className="font-mono text-[var(--color-amber)]">?</kbd> anywhere (outside a
          text field) to open this help.
        </p>
      </div>
    </div>
  );
}
