import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { ApiError, networkError } from "./api/errors";
import { reportRequest, useOnline } from "./online";

describe("useOnline", () => {
  it("follows the browser's online and offline events", () => {
    const { result } = renderHook(() => useOnline());

    act(() => {
      window.dispatchEvent(new Event("offline"));
    });
    expect(result.current).toBe(false);

    act(() => {
      window.dispatchEvent(new Event("online"));
    });
    expect(result.current).toBe(true);
  });

  it("goes offline on a failed request and back on the next success", () => {
    const { result } = renderHook(() => useOnline());

    act(() => reportRequest(networkError()));
    expect(result.current).toBe(false);

    act(() => reportRequest(null));
    expect(result.current).toBe(true);
  });

  it("stays online for API errors that reached the server", () => {
    const { result } = renderHook(() => useOnline());

    act(() => reportRequest(new ApiError(404, "not_found", "Not found.")));

    expect(result.current).toBe(true);
  });
});

describe("recovery", () => {
  it("probes the API while it is unreachable and comes back online", async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn<(input: RequestInfo | URL) => Promise<Response>>(
      async () => new Response("{}", { status: 200 }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const { result } = renderHook(() => useOnline());

    act(() => reportRequest(networkError()));
    expect(result.current).toBe(false);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(5_000);
    });

    expect(String(fetchMock.mock.calls[0]?.[0])).toContain("/api/healthz");
    expect(result.current).toBe(true);
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });
});
