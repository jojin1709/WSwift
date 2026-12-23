// SPDX-License-Identifier: AGPL-3.0-only
import { useEffect } from "react";

interface ShortcutHandlers {
  onCommandPalette: () => void;
  onToggleLogs: () => void;
  onToggleSidebar: () => void;
  onHelpKey?: () => void;
}

function isTypingTarget(event: KeyboardEvent): boolean {
  const target = event.target;
  if (!(target instanceof HTMLElement)) return false;
  return (
    target.tagName === "INPUT" ||
    target.tagName === "TEXTAREA" ||
    target.tagName === "SELECT" ||
    target.isContentEditable
  );
}

export function useShortcuts({
  onCommandPalette,
  onToggleLogs,
  onToggleSidebar,
  onHelpKey,
}: ShortcutHandlers): void {
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      // "?" opens shortcuts help, but never while typing somewhere.
      if (event.key === "?" && !event.ctrlKey && !event.metaKey && !isTypingTarget(event)) {
        event.preventDefault();
        onHelpKey?.();
        return;
      }

      if (!(event.ctrlKey || event.metaKey)) return;

      const key = event.key.toLowerCase();
      if (key === "k") {
        event.preventDefault();
        onCommandPalette();
      } else if (key === "`") {
        event.preventDefault();
        onToggleLogs();
      } else if (key === "b") {
        event.preventDefault();
        onToggleSidebar();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onCommandPalette, onToggleLogs, onToggleSidebar, onHelpKey]);
}
