import { useEffect, useState } from "react";
import { Minus, Square, Copy, X, Search, Flame } from "lucide-react";
import {
  closeWindow,
  isWindowMaximized,
  minimizeWindow,
  onWindowResized,
  toggleMaximizeWindow,
} from "@/lib/tauri";

interface TitlebarProps {
  onOpenPalette: () => void;
}

export function Titlebar({ onOpenPalette }: TitlebarProps) {
  const [maximized, setMaximized] = useState(false);

  useEffect(() => {
    let active = true;
    let unlisten: (() => void) | undefined;

    isWindowMaximized()
      .then((value) => {
        if (active) setMaximized(value);
      })
      .catch(() => {
        // Ignore outside Tauri runtime (e.g. plain Vite browser preview)
      });

    onWindowResized((value) => {
      if (active) setMaximized(value);
    })
      .then((fn) => {
        if (active) unlisten = fn;
        else fn();
      })
      .catch(() => {
        // Ignore outside Tauri runtime
      });

    return () => {
      active = false;
      unlisten?.();
    };
  }, []);

  return (
    <header
      data-tauri-drag-region
      className="flex h-9 shrink-0 items-center justify-between border-b border-[var(--color-border)] bg-[var(--color-bg)] pl-3 select-none"
    >
      {/* Left: Brand */}
      <div
        data-tauri-drag-region
        className="flex items-center gap-2 text-sm font-semibold tracking-tight text-[var(--color-text)]"
      >
        <div
          data-tauri-drag-region
          className="flex h-5 w-5 items-center justify-center rounded-md bg-[var(--color-amber)]/15 text-[var(--color-amber)]"
        >
          <Flame className="h-3.5 w-3.5" aria-hidden="true" />
        </div>
        <span data-tauri-drag-region>WSwift</span>
      </div>

      {/* Center: Command Palette Pill */}
      <button
        type="button"
        onClick={onOpenPalette}
        aria-label="Open command palette"
        className="flex h-6 w-64 items-center justify-between rounded-full border border-[var(--color-border)] bg-[var(--color-surface)] px-3 text-xs text-[var(--color-muted)] transition-colors duration-150 ease-out hover:border-white/15 hover:text-[var(--color-text)]"
      >
        <span className="flex items-center gap-1.5">
          <Search className="h-3 w-3" aria-hidden="true" />
          <span>Search commands...</span>
        </span>
        <kbd className="rounded border border-[var(--color-border)] px-1.5 py-0.5 font-mono text-[10px] leading-none text-[var(--color-muted)]">
          Ctrl+K
        </kbd>
      </button>

      {/* Right: Window Controls */}
      <div className="flex h-full items-center">
        <button
          type="button"
          onClick={() => void minimizeWindow()}
          aria-label="Minimize window"
          className="flex h-full w-11 items-center justify-center text-[var(--color-muted)] transition-colors duration-150 ease-out hover:bg-white/10 hover:text-[var(--color-text)]"
        >
          <Minus className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
        <button
          type="button"
          onClick={() => void toggleMaximizeWindow()}
          aria-label={maximized ? "Restore window" : "Maximize window"}
          className="flex h-full w-11 items-center justify-center text-[var(--color-muted)] transition-colors duration-150 ease-out hover:bg-white/10 hover:text-[var(--color-text)]"
        >
          {maximized ? (
            <Copy className="h-3 w-3" aria-hidden="true" />
          ) : (
            <Square className="h-3 w-3" aria-hidden="true" />
          )}
        </button>
        <button
          type="button"
          onClick={() => void closeWindow()}
          aria-label="Close window"
          className="flex h-full w-11 items-center justify-center text-[var(--color-muted)] transition-colors duration-150 ease-out hover:bg-[var(--color-error)] hover:text-white"
        >
          <X className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>
    </header>
  );
}
