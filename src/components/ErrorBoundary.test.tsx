// SPDX-License-Identifier: AGPL-3.0-only
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { ErrorBoundary } from "./ErrorBoundary";

function Boom(): never {
  throw new Error("kaboom-test-error");
}

describe("ErrorBoundary", () => {
  const writeText = vi.fn(async (_text: string) => {});

  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    Object.assign(navigator, { clipboard: { writeText } });
    writeText.mockClear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("renders healthy children untouched", () => {
    render(
      <ErrorBoundary>
        <p>all good</p>
      </ErrorBoundary>
    );
    expect(screen.getByText("all good")).toBeTruthy();
  });

  it("shows a friendly crash screen with copy-details instead of a blank window", async () => {
    render(
      <ErrorBoundary>
        <Boom />
      </ErrorBoundary>
    );

    expect(screen.getByText(/Something broke/)).toBeTruthy();
    expect(screen.getByText(/kaboom-test-error/)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /Copy details/ }));
    expect(writeText).toHaveBeenCalledTimes(1);
    expect(writeText.mock.calls[0][0]).toContain("kaboom-test-error");
    expect(await screen.findByText(/Copied!/)).toBeTruthy();
  });
});
