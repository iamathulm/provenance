import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

// WebGL is not available in jsdom.
vi.mock("@/components/bits/Particles", () => ({
  default: () => <canvas data-testid="particles" />,
}));

import { HeroBackground } from "./hero-background";

describe("HeroBackground", () => {
  afterEach(() => {
    cleanup(); // unmount while the stubs are still there
    Reflect.deleteProperty(window, "requestIdleCallback");
    Reflect.deleteProperty(window, "cancelIdleCallback");
  });

  it("starts the particle field only once the browser is idle", async () => {
    const callbacks: IdleRequestCallback[] = [];
    window.requestIdleCallback = (callback) => callbacks.push(callback);
    window.cancelIdleCallback = vi.fn();

    render(<HeroBackground />);

    expect(screen.queryByTestId("particles")).toBeNull();
    expect(callbacks).toHaveLength(1);

    await act(async () => callbacks[0]?.({ didTimeout: false, timeRemaining: () => 50 }));

    expect(await screen.findByTestId("particles")).toBeDefined();
  });

  it("cancels the idle request when it unmounts first", () => {
    window.requestIdleCallback = () => 7;
    const cancel = vi.fn();
    window.cancelIdleCallback = cancel;

    render(<HeroBackground />).unmount();

    expect(cancel).toHaveBeenCalledWith(7);
  });
});
