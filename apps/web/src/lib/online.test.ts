import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";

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
