// SPDX-License-Identifier: AGPL-3.0-only
import type { ComponentType } from "react";
import {
  LayoutDashboard,
  FolderGit2,
  Hammer,
  Smartphone,
  Cloud,
  Camera,
  Code2,
  Settings,
} from "lucide-react";

export type NavPage =
  | "dashboard"
  | "projects"
  | "build"
  | "devices"
  | "cloud"
  | "preview"
  | "editor"
  | "settings";

interface NavItem {
  id: NavPage;
  label: string;
  icon: ComponentType<{ className?: string }>;
}

const NAV_ITEMS: NavItem[] = [
  { id: "dashboard", label: "Dashboard", icon: LayoutDashboard },
  { id: "projects", label: "Projects", icon: FolderGit2 },
  { id: "build", label: "Build", icon: Hammer },
  { id: "devices", label: "Devices", icon: Smartphone },
  { id: "cloud", label: "Cloud", icon: Cloud },
  { id: "preview", label: "Preview", icon: Camera },
  { id: "editor", label: "Editor", icon: Code2 },
  { id: "settings", label: "Settings", icon: Settings },
];

interface RailProps {
  activePage: NavPage;
  onSelectPage: (page: NavPage) => void;
}

export function Rail({ activePage, onSelectPage }: RailProps) {
  return (
    <nav
      aria-label="Primary navigation"
      className="flex w-16 shrink-0 flex-col items-center gap-2 border-r border-[var(--color-border)] bg-[var(--color-bg)] py-3"
    >
      {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
        const isActive = activePage === id;
        return (
          <button
            key={id}
            type="button"
            title={label}
            aria-label={label}
            aria-current={isActive ? "page" : undefined}
            onClick={() => onSelectPage(id)}
            className={`group relative flex h-10 w-10 items-center justify-center rounded-[var(--radius-button)] transition-colors duration-150 ease-out ${
              isActive
                ? "bg-[var(--color-amber)]/12 text-[var(--color-amber)]"
                : "text-[var(--color-muted)] hover:bg-[var(--color-surface-hover)] hover:text-[var(--color-text)]"
            }`}
          >
            {isActive && (
              <span
                aria-hidden="true"
                className="absolute -left-3 h-5 w-0.5 rounded-r bg-[var(--color-amber)]"
              />
            )}
            <Icon className="h-5 w-5" aria-hidden="true" />
          </button>
        );
      })}
    </nav>
  );
}
