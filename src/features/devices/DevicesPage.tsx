// SPDX-License-Identifier: AGPL-3.0-only
import {
  AlertCircle,
  Check,
  Circle,
  Loader2,
  RefreshCw,
  ShieldAlert,
  Smartphone,
} from "lucide-react";
import type { UsbipDevice } from "@/lib/tauri";
import { buildConnectChecklist, partitionDevices } from "./deviceList";

interface DevicesPageProps {
  devices: UsbipDevice[];
  loading: boolean;
  error: string | null;
  usbmuxdOk: boolean | null;
  onRefresh: () => void;
  onBindDevice: (busid: string) => void;
  onAttachDevice: (busid: string) => void;
  onOpenDoctor: () => void;
  onOpenWizardUsbipd: () => void;
}

function DeviceActions({
  device,
  onBindDevice,
  onAttachDevice,
}: {
  device: UsbipDevice;
  onBindDevice: (busid: string) => void;
  onAttachDevice: (busid: string) => void;
}) {
  const attached = device.state.toLowerCase() === "attached";
  const shared = device.state.toLowerCase() === "shared";
  return (
    <div className="flex shrink-0 items-center gap-1.5">
      {!shared && !attached && (
        <button
          type="button"
          onClick={() => onBindDevice(device.busid)}
          title="Requires administrator permission (UAC)"
          className="inline-flex items-center gap-1 rounded border border-[var(--color-border)] bg-[var(--color-surface)] px-2.5 py-1 text-[11px] font-medium text-[var(--color-text)] hover:border-[var(--color-warn)]/40 hover:text-[var(--color-warn)]"
        >
          <ShieldAlert className="h-3 w-3" aria-hidden="true" />
          <span>Bind</span>
        </button>
      )}
      {!attached && (
        <button
          type="button"
          onClick={() => onAttachDevice(device.busid)}
          className="rounded bg-[var(--color-amber)] px-2.5 py-1 text-[11px] font-semibold text-[#0B0D11] hover:bg-[var(--color-orange)]"
        >
          Attach to WSL
        </button>
      )}
      {attached && (
        <span className="rounded bg-[var(--color-ok)]/15 px-2 py-1 text-[10px] font-semibold text-[var(--color-ok)]">
          Attached to WSL
        </span>
      )}
    </div>
  );
}

/**
 * Devices page: full-size iPhone/USBIPD management — connect checklist,
 * Apple devices first, other USB devices collapsed, empty state, and the
 * (honest) iPhone-install note.
 */
export function DevicesPage({
  devices,
  loading,
  error,
  usbmuxdOk,
  onRefresh,
  onBindDevice,
  onAttachDevice,
  onOpenDoctor,
  onOpenWizardUsbipd,
}: DevicesPageProps) {
  const { apple, others } = partitionDevices(devices);
  const checklist = buildConnectChecklist(devices, usbmuxdOk);

  return (
    <div className="flex flex-col gap-5">
      <div className="glass-card flex flex-wrap items-center justify-between gap-3 p-5">
        <div className="flex items-center gap-2.5">
          <Smartphone className="h-5 w-5 text-[var(--color-amber)]" aria-hidden="true" />
          <div>
            <h1 className="text-base font-semibold text-[var(--color-text)]">Devices</h1>
            <p className="text-xs text-[var(--color-muted)]">
              Share your iPhone with WSL2 over USB/IP so xtool can install builds on it.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onRefresh}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-[var(--radius-button)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-1.5 text-xs font-medium text-[var(--color-text)] hover:bg-[var(--color-surface-hover)] disabled:opacity-50"
        >
          <RefreshCw
            className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`}
            aria-hidden="true"
          />
          <span>{loading ? "Refreshing…" : "Refresh devices"}</span>
        </button>
      </div>

      {error && (
        <div className="flex flex-col gap-1 rounded-[var(--radius-card)] border border-[var(--color-error)]/40 bg-[var(--color-error)]/10 px-4 py-3 text-xs text-[var(--color-error)]">
          <span className="flex items-center gap-1.5">
            <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </span>
          <button
            type="button"
            onClick={onOpenWizardUsbipd}
            className="self-start text-[var(--color-amber)] hover:underline"
          >
            Open the Setup Wizard step 3 to install usbipd-win
          </button>
        </div>
      )}

      {/* Connect checklist */}
      <section className="glass-card flex flex-col gap-3 p-5" aria-label="Connect your iPhone checklist">
        <h2 className="text-sm font-semibold text-[var(--color-text)]">
          Connect your iPhone — step by step
        </h2>
        <ol className="flex flex-col gap-2.5">
          {checklist.map((step, idx) => (
            <li key={step.id} className="flex items-start gap-2.5 text-xs">
              {step.done ? (
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--color-ok)]/15 text-[var(--color-ok)]">
                  <Check className="h-3 w-3" aria-hidden="true" />
                </span>
              ) : (
                <Circle className="mt-0.5 h-5 w-5 shrink-0 text-[var(--color-muted)]" aria-hidden="true" />
              )}
              <span>
                <span className={step.done ? "text-[var(--color-muted)] line-through" : "font-medium text-[var(--color-text)]"}>
                  {idx + 1}. {step.label}
                </span>
                <span className="block text-[var(--color-muted)]">{step.detail}</span>
              </span>
            </li>
          ))}
        </ol>
      </section>

      {/* Apple devices / empty state */}
      <section className="glass-card p-5" aria-label="Apple devices">
        <h2 className="text-sm font-semibold text-[var(--color-text)]">Your iPhone</h2>
        {loading && devices.length === 0 ? (
          <p className="mt-3 flex items-center gap-2 text-xs text-[var(--color-muted)]">
            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            Looking for USB devices…
          </p>
        ) : apple.length === 0 ? (
          <div className="mt-3 flex flex-col items-start gap-2 text-xs leading-relaxed text-[var(--color-muted)]">
            <p className="flex items-center gap-2 text-[var(--color-text)]">
              <Smartphone className="h-4 w-4 text-[var(--color-muted)]" aria-hidden="true" />
              <span className="font-medium">No iPhone found</span>
            </p>
            <p>
              No Apple device (vendor 05ac) showed up in the USBIPD list. Check the cable is a
              data cable, the phone is unlocked and trusted, then refresh. Still nothing? The
              checklist above walks through it, and the Doctor can tell you which piece is
              missing.
            </p>
            <button
              type="button"
              onClick={onRefresh}
              disabled={loading}
              className="rounded-[var(--radius-button)] bg-[var(--color-amber)] px-3 py-1.5 text-xs font-semibold text-[#0B0D11] hover:bg-[var(--color-orange)] disabled:opacity-50"
            >
              Refresh devices
            </button>
          </div>
        ) : (
          <div className="mt-3 flex flex-col gap-2">
            {apple.map((device) => (
              <div
                key={device.busid}
                className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-button)] border border-[var(--color-amber)]/40 bg-[var(--color-amber)]/10 px-3 py-2"
              >
                <div className="min-w-0">
                  <p className="truncate font-mono text-xs font-semibold text-[var(--color-text)]">
                    {device.busid} · Apple · {device.vidPid}
                  </p>
                  <p className="truncate text-[11px] text-[var(--color-muted)]" title={device.device}>
                    {device.device} — {device.state}
                  </p>
                </div>
                <DeviceActions
                  device={device}
                  onBindDevice={onBindDevice}
                  onAttachDevice={onAttachDevice}
                />
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Other USB devices (collapsed) */}
      {others.length > 0 && (
        <details className="glass-card group p-5">
          <summary className="cursor-pointer text-xs font-medium text-[var(--color-muted)] hover:text-[var(--color-text)]">
            Other USB devices ({others.length})
          </summary>
          <div className="mt-3 flex flex-col gap-1.5">
            {others.map((device) => (
              <div
                key={device.busid}
                className="flex items-center justify-between gap-2 rounded-[var(--radius-button)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-1.5 text-[11px]"
              >
                <span className="min-w-0 truncate text-[var(--color-text)]">
                  <span className="font-mono font-semibold">{device.busid}</span>{" "}
                  <span className="text-[var(--color-muted)]">
                    {device.device} ({device.vidPid}) — {device.state}
                  </span>
                </span>
              </div>
            ))}
          </div>
        </details>
      )}

      {/* iPhone install (honest status) */}
      <section className="glass-card flex flex-col gap-2 p-5">
        <h2 className="text-sm font-semibold text-[var(--color-text)]">Install on iPhone</h2>
        <p className="text-xs leading-relaxed text-[var(--color-muted)]">
          Needs an iPhone and Xcode.xip, coming soon. Local installs use xtool inside WSL2 and
          a one-time Xcode.xip you download from Apple yourself — free Apple ID builds expire
          after <strong>7 days</strong>. Until your iPhone is attached above, use{" "}
          <strong>Build on Cloud Mac</strong> to produce an unsigned IPA.
        </p>
        <div>
          <button
            type="button"
            onClick={onOpenDoctor}
            className="rounded-[var(--radius-button)] border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-1.5 text-xs font-medium text-[var(--color-text)] hover:bg-[var(--color-surface-hover)]"
          >
            Open the Environment Doctor
          </button>
        </div>
      </section>
    </div>
  );
}
