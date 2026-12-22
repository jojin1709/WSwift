import { useEffect } from "react";

interface ShortcutHandlers {
  onCommandPalette: () => void;
  onToggleLogs: () => void;
  onToggleSidebar: () => void;
}

export function useShortcuts({
  onCommandPalette,
  onToggleLogs,
  onToggleSidebar,
}: ShortcutHandlers): void {
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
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
  }, [onCommandPalette, onToggleLogs, onToggleSidebar]);
}
