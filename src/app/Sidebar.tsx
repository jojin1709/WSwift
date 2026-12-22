import { Smartphone, Cloud, Terminal, Zap } from "lucide-react";

export function Sidebar() {
  return (
    <aside
      aria-label="Status sidebar"
      className="flex w-[300px] shrink-0 flex-col gap-3 overflow-y-auto border-l border-[var(--color-border)] bg-[var(--color-bg)] p-3"
    >
      {/* iPhone status card */}
      <section className="glass-card p-3.5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-xs font-medium text-[var(--color-text)]">
            <Smartphone className="h-4 w-4 text-[var(--color-muted)]" aria-hidden="true" />
            <span>iPhone</span>
          </div>
          <span className="h-2 w-2 rounded-full bg-[var(--color-muted)]" title="Not checked yet" />
        </div>
        <p className="mt-2 text-xs text-[var(--color-muted)]">
          No device detected yet. Connect via USB to inspect in Phase 4.
        </p>
      </section>

      {/* Cloud Mac card */}
      <section className="glass-card p-3.5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-xs font-medium text-[var(--color-text)]">
            <Cloud className="h-4 w-4 text-[var(--color-muted)]" aria-hidden="true" />
            <span>Cloud Mac</span>
          </div>
          <span className="h-2 w-2 rounded-full bg-[var(--color-muted)]" title="Not configured" />
        </div>
        <p className="mt-2 text-xs text-[var(--color-muted)]">
          GitHub Actions macOS runner not configured yet.
        </p>
      </section>

      {/* WSL card */}
      <section className="glass-card p-3.5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-xs font-medium text-[var(--color-text)]">
            <Terminal className="h-4 w-4 text-[var(--color-muted)]" aria-hidden="true" />
            <span>WSL2</span>
          </div>
          <span className="h-2 w-2 rounded-full bg-[var(--color-muted)]" title="Not checked yet" />
        </div>
        <p className="mt-2 text-xs text-[var(--color-muted)]">
          Environment checks will run in Phase 2.
        </p>
      </section>

      {/* Quick actions card */}
      <section className="glass-card p-3.5">
        <div className="flex items-center gap-2 text-xs font-medium text-[var(--color-text)]">
          <Zap className="h-4 w-4 text-[var(--color-muted)]" aria-hidden="true" />
          <span>Quick Actions</span>
        </div>
        <p className="mt-2 text-xs text-[var(--color-muted)]">
          Actions will appear here once process streaming and checks are connected.
        </p>
      </section>
    </aside>
  );
}
