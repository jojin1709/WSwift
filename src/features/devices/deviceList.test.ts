// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, it } from "vitest";
import type { UsbipDevice } from "@/lib/tauri";
import { buildConnectChecklist, isAppleDevice, partitionDevices } from "./deviceList";

function dev(partial: Partial<UsbipDevice>): UsbipDevice {
  return {
    busid: "1-1",
    vidPid: "046d:c52b",
    device: "USB Receiver",
    state: "Not shared",
    isApple: false,
    ...partial,
  };
}

const appleShared = dev({
  busid: "2-4",
  vidPid: "05ac:12a8",
  device: "Apple Mobile Device USB Composite Device",
  state: "Shared",
  isApple: true,
});
const appleAttached = dev({
  busid: "2-5",
  vidPid: "05ac:12a8",
  device: "Apple Mobile Device USB Composite Device",
  state: "Attached",
  isApple: true,
});

describe("partitionDevices", () => {
  it("puts Apple (05ac) devices first and the rest in others", () => {
    const mouse = dev({ busid: "1-2" });
    const { apple, others } = partitionDevices([mouse, appleShared]);
    expect(apple.map((d) => d.busid)).toEqual(["2-4"]);
    expect(others.map((d) => d.busid)).toEqual(["1-2"]);
  });

  it("detects Apple by VID even when the flag is missing", () => {
    expect(isAppleDevice(dev({ vidPid: "05AC:12a8", isApple: false }))).toBe(true);
    expect(isAppleDevice(dev({ vidPid: "046d:c52b" }))).toBe(false);
  });
});

describe("buildConnectChecklist", () => {
  it("starts all-undone with no devices", () => {
    const steps = buildConnectChecklist([], false);
    expect(steps.map((s) => s.done)).toEqual([false, false, false, false, false]);
  });

  it("marks plug-in done when an iPhone is present", () => {
    const steps = buildConnectChecklist([appleShared], null);
    expect(steps[0].done).toBe(true);
    expect(steps[1].done).toBe(true); // shared implies trusted + bound
    expect(steps[3].done).toBe(false); // not attached yet
  });

  it("marks attach done only when attached, and usbmuxd from the Doctor", () => {
    const steps = buildConnectChecklist([appleAttached], true);
    expect(steps[3].done).toBe(true);
    expect(steps[4].done).toBe(true);
  });
});
