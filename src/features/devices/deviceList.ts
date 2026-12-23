// SPDX-License-Identifier: AGPL-3.0-only
import type { UsbipDevice } from "@/lib/tauri";

/** True for Apple USB devices (vendor id 05ac), via the backend flag or VID:PID. */
export function isAppleDevice(device: UsbipDevice): boolean {
  return device.isApple || device.vidPid.toLowerCase().startsWith("05ac:");
}

/** Splits devices into Apple devices (shown first) and everything else. */
export function partitionDevices(devices: UsbipDevice[]): {
  apple: UsbipDevice[];
  others: UsbipDevice[];
} {
  const apple: UsbipDevice[] = [];
  const others: UsbipDevice[] = [];
  for (const device of devices) {
    if (isAppleDevice(device)) apple.push(device);
    else others.push(device);
  }
  return { apple, others };
}

export interface ChecklistStep {
  id: string;
  label: string;
  detail: string;
  done: boolean;
}

/**
 * "Connect your iPhone" checklist state derived from the live usbipd list.
 * The Trust step happens on the phone itself and cannot be detected, so it
 * stays manually actionable until the device is bound/shared.
 */
export function buildConnectChecklist(
  devices: UsbipDevice[],
  usbmuxdOk: boolean | null
): ChecklistStep[] {
  const { apple } = partitionDevices(devices);
  const anyApple = apple.length > 0;
  const anySharedOrAttached = apple.some((d) => {
    const state = d.state.toLowerCase();
    return state === "shared" || state === "attached";
  });
  const anyAttached = apple.some((d) => d.state.toLowerCase() === "attached");

  return [
    {
      id: "plug-in",
      label: "Plug in your iPhone",
      detail: "Use a data-capable USB cable, plugged directly into this PC.",
      done: anyApple,
    },
    {
      id: "trust",
      label: "Trust this computer on the phone",
      detail: "Unlock the iPhone and tap Trust when Windows asks.",
      done: anySharedOrAttached,
    },
    {
      id: "bind",
      label: "Bind the device (administrator)",
      detail: "Click Bind below — Windows will ask for permission (UAC).",
      done: anySharedOrAttached,
    },
    {
      id: "attach",
      label: "Attach to WSL",
      detail: "Click Attach to WSL so Linux tools can see the phone.",
      done: anyAttached,
    },
    {
      id: "usbmuxd",
      label: "Check usbmuxd is running in WSL",
      detail: "The Environment Doctor's usbmuxd check should pass.",
      done: usbmuxdOk === true,
    },
  ];
}
