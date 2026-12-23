// SPDX-License-Identifier: AGPL-3.0-only
import { useEffect, useMemo, useRef, useState } from "react";
import { CornerDownLeft, Search, X } from "lucide-react";
import { filterCommands, type PaletteCommand } from "./paletteFilter";

interface CommandPaletteProps {
  open: boolean;
  commands: PaletteCommand[];
  onClose: () => void;
}

/**
 * Ctrl+K command palette: fuzzy search with keyboard navigation
 * (↑/↓ to move, Enter to run, Esc to close). Disabled commands are
 * shown with their hint and cannot be run.
 */
export function CommandPalette({ open, commands, onClose }: CommandPaletteProps) {
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const filtered = useMemo(() => filterCommands(commands, query), [commands, query]);

  useEffect(() => {
    if (!open) return;
    setQuery("");
    setActiveIndex(0);
    // Focus after mount so keyboard navigation works immediately.
    const timer = window.setTimeout(() => inputRef.current?.focus(), 30);
    return () => window.clearTimeout(timer);
  }, [open]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  if (!open) return null;

  const runActive = (index: number) => {
    const command = filtered[index];
    if (!command || command.disabled) return;
    onClose();
    command.run();
  };

  const handleKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActiveIndex((prev) =>
        filtered.length === 0 ? 0 : Math.min(prev + 1, filtered.length - 1)
      );
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex((prev) => Math.max(prev - 1, 0));
    } else if (event.key === "Enter") {
      event.preventDefault();
      runActive(activeIndex);
    } else if (event.key === "Escape") {
      event.preventDefault();
      onClose();
    }
  };

  let lastGroup: string | null = null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Command palette"
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/75 p-4 pt-[12vh] backdrop-blur-sm"
      onMouseDown={onClose}
    >
      <div
        className="glass-card flex w-full max-w-xl flex-col overflow-hidden bg-[#0F1218]"
        onMouseDown={(event) => event.stopPropagation()}
      >
        {/* Search input */}
        <div className="flex items-center gap-2 border-b border-[var(--color-border)] px-4 py-3">
          <Search
            className="h-4 w-4 shrink-0 text-[var(--color-amber)]"
            aria-hidden="true"
          />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Type a command or page name…"
            aria-label="Search commands"
            className="min-w-0 flex-1 bg-transparent text-sm text-[var(--color-text)] outline-none placeholder:text-[var(--color-muted)]"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="Close command palette"
            className="rounded p-1 text-[var(--color-muted)] hover:bg-white/10 hover:text-[var(--color-text)]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Results */}
        <div className="max-h-[50vh] overflow-y-auto p-1.5" role="listbox" aria-label="Commands">
          {filtered.length === 0 ? (
            <p className="px-3 py-6 text-center text-xs text-[var(--color-muted)]">
              No commands match “{query}”.
            </p>
          ) : (
            filtered.map((command, index) => {
              const showGroup = command.group !== lastGroup;
              lastGroup = command.group;
              const active = index === activeIndex;
              return (
                <div key={command.id}>
                  {showGroup && (
                    <p className="px-2 pt-2 pb-1 text-[10px] font-semibold tracking-wide text-[var(--color-muted)] uppercase">
                      {command.group}
                    </p>
                  )}
                  <button
                    type="button"
                    role="option"
                    aria-selected={active}
                    disabled={command.disabled}
                    onMouseEnter={() => setActiveIndex(index)}
                    onClick={() => runActive(index)}
                    className={`flex w-full items-center justify-between gap-3 rounded-[var(--radius-button)] px-2.5 py-2 text-left text-xs transition-colors duration-150 ${
                      active
                        ? "bg-[var(--color-amber)]/15 text-[var(--color-text)]"
                        : "text-[var(--color-muted)] hover:bg-white/5"
                    } ${command.disabled ? "opacity-45" : ""}`}
                  >
                    <span className="min-w-0">
                      <span className="block truncate font-medium">{command.label}</span>
                      {command.disabled && command.hint && (
                        <span className="block truncate text-[10px] text-[var(--color-muted)]">
                          {command.hint}
                        </span>
                      )}
                    </span>
                    <span className="flex shrink-0 items-center gap-2">
                      {command.shortcut && (
                        <kbd className="rounded border border-[var(--color-border)] px-1.5 py-0.5 font-mono text-[10px] leading-none">
                          {command.shortcut}
                        </kbd>
                      )}
                      {active && !command.disabled && (
                        <CornerDownLeft
                          className="h-3 w-3 text-[var(--color-amber)]"
                          aria-hidden="true"
                        />
                      )}
                    </span>
                  </button>
                </div>
              );
            })
          )}
        </div>

        <div className="flex items-center gap-3 border-t border-[var(--color-border)] px-4 py-2 text-[10px] text-[var(--color-muted)]">
          <span>
            <kbd className="font-mono">↑↓</kbd> navigate
          </span>
          <span>
            <kbd className="font-mono">↵</kbd> run
          </span>
          <span>
            <kbd className="font-mono">esc</kbd> close
          </span>
        </div>
      </div>
    </div>
  );
}
