// SPDX-License-Identifier: AGPL-3.0-only
import { Component, type ReactNode } from "react";
import { AlertCircle, Check, Copy } from "lucide-react";

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  error: Error | null;
  componentStack: string | null;
  copied: boolean;
}

/**
 * Global React error boundary: a friendly “Something broke” screen with a
 * “Copy details” action instead of a blank window when rendering throws.
 */
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null, componentStack: null, copied: false };

  static getDerivedStateFromError(error: Error): Partial<ErrorBoundaryState> {
    return { error };
  }

  componentDidCatch(error: Error, info: { componentStack?: string | null }) {
    console.error("WSwift UI error:", error, info.componentStack);
    this.setState({ componentStack: info.componentStack ?? null });
  }

  handleCopyDetails = async () => {
    const { error, componentStack } = this.state;
    if (!error) return;
    const text = [
      "WSwift crashed with an unexpected UI error.",
      `Error: ${error.name}: ${error.message}`,
      error.stack ? `\nStack:\n${error.stack}` : "",
      componentStack ? `\nComponent stack:${componentStack}` : "",
    ].join("\n");
    try {
      await navigator.clipboard.writeText(text);
      this.setState({ copied: true });
      window.setTimeout(() => this.setState({ copied: false }), 2000);
    } catch {
      // Clipboard API may be unavailable in restricted contexts
    }
  };

  handleReload = () => {
    window.location.reload();
  };

  render() {
    const { error, copied } = this.state;
    if (!error) return this.props.children;

    return (
      <div className="flex h-screen w-screen items-center justify-center bg-[var(--color-bg)] p-6 text-[var(--color-text)]">
        <div className="glass-card flex max-w-md flex-col items-start gap-3 p-6">
          <p className="flex items-center gap-2 text-base font-semibold">
            <AlertCircle className="h-5 w-5 text-[var(--color-error)]" aria-hidden="true" />
            Something broke
          </p>
          <p className="text-xs leading-relaxed text-[var(--color-muted)]">
            WSwift hit an unexpected error and couldn't finish rendering this screen. Your
            projects and settings are still saved. Copy the details below and send them to the
            developer, then reload.
          </p>
          <pre className="max-h-32 w-full overflow-auto whitespace-pre-wrap break-words rounded-[var(--radius-button)] border border-[var(--color-border)] bg-black/30 px-3 py-2 font-mono text-[11px] text-[var(--color-error)]">
            {error.message}
          </pre>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void this.handleCopyDetails()}
              className="inline-flex items-center gap-1.5 rounded-[var(--radius-button)] bg-[var(--color-amber)] px-3 py-1.5 text-xs font-semibold text-[#0B0D11] hover:bg-[var(--color-orange)]"
            >
              {copied ? (
                <Check className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>{copied ? "Copied!" : "Copy details"}</span>
            </button>
            <button
              type="button"
              onClick={this.handleReload}
              className="rounded-[var(--radius-button)] border border-[var(--color-border)] px-3 py-1.5 text-xs font-medium text-[var(--color-text)] hover:bg-[var(--color-surface-hover)]"
            >
              Reload WSwift
            </button>
          </div>
        </div>
      </div>
    );
  }
}
