import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { json, mockApi } from "@/test/api";

import { ApiError } from "@/lib/api/errors";

import { ServerWake, wakeOnGatewayError } from "./server-wake";

function renderWake() {
  const client = new QueryClient();
  const invalidate = vi.spyOn(client, "invalidateQueries");
  render(
    <QueryClientProvider client={client}>
      <ServerWake />
    </QueryClientProvider>,
  );
  return { invalidate };
}

/** Let pending fetches settle, then move fake time forward. */
async function advance(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

describe("ServerWake", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("shows nothing when the API is ready", async () => {
    mockApi({ "GET /readyz": () => json(200, { status: "ready" }) });
    renderWake();
    await advance(10);

    expect(screen.queryByRole("status")).toBeNull();
  });

  it("shows the starting banner with elapsed seconds until the API is ready", async () => {
    let calls = 0;
    mockApi({
      "GET /readyz": () => {
        calls += 1;
        return calls <= 2
          ? json(503, { status: "starting", waiting_for: ["models"] })
          : json(200, { status: "ready" });
      },
    });
    const { invalidate } = renderWake();
    await advance(10);

    expect(screen.getByRole("status").textContent).toContain("Starting the demo server");
    expect(screen.getByRole("status").textContent).toContain("usually wakes in under half a minute");
    await advance(3_000);
    expect(screen.getByRole("status").textContent).toMatch(/3 s/);
    await advance(3_000);

    expect(screen.queryByRole("status")).toBeNull();
    expect(invalidate).toHaveBeenCalled();
  });

  it("treats a gateway error like a sleeping server", async () => {
    mockApi({
      "GET /readyz": () => new Response("<html>Bad gateway</html>", { status: 502 }),
    });
    renderWake();
    await advance(10);

    expect(screen.getByRole("status").textContent).toContain("Starting the demo server");
    expect(screen.getByRole("status").textContent).not.toContain("could not be reached");
  });

  it("gives up after 180 s and offers a retry", async () => {
    mockApi({ "GET /readyz": () => json(503, { status: "starting", waiting_for: ["models"] }) });
    renderWake();
    await advance(181_000);

    expect(screen.getByRole("status").textContent).toContain("The demo server did not start");
    mockApi({ "GET /readyz": () => json(200, { status: "ready" }) });
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await advance(10);

    expect(screen.queryByRole("status")).toBeNull();
  });

  it("shows the banner again when a later request hits a gateway error", async () => {
    let ready = true;
    mockApi({
      "GET /readyz": () =>
        ready ? json(200, { status: "ready" }) : json(503, { status: "starting", waiting_for: ["models"] }),
    });
    const { invalidate } = renderWake();
    await advance(10);
    expect(screen.queryByRole("status")).toBeNull();

    ready = false; // the API scaled to zero while the tab sat idle
    act(() => wakeOnGatewayError(new ApiError(504, "bad_gateway", "The server could not be reached. Try again.")));
    await advance(10);
    expect(screen.getByRole("status").textContent).toContain("Starting the demo server");

    ready = true;
    await advance(3_000);
    expect(screen.queryByRole("status")).toBeNull();
    expect(invalidate).toHaveBeenCalled();
  });

  it("ignores errors that are not about reaching the server", async () => {
    const { fetchMock } = mockApi({ "GET /readyz": () => json(200, { status: "ready" }) });
    renderWake();
    await advance(10);
    const probes = fetchMock.mock.calls.length;

    act(() => wakeOnGatewayError(new ApiError(404, "not_found", "Not found")));
    await advance(10);

    expect(fetchMock.mock.calls.length).toBe(probes);
  });

  it("keeps the announced text steady while the seconds count", async () => {
    mockApi({ "GET /readyz": () => json(503, { status: "starting", waiting_for: ["models"] }) });
    renderWake();
    await advance(10);

    const counter = screen.getByRole("status").querySelector("span[aria-hidden=true]");
    expect(counter?.textContent).toMatch(/\d+ s/);
  });
});
