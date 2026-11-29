import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { apiError, json, mockApi } from "@/test/api";
import { renderWithQuery } from "@/test/render";

import { AnalyticsView } from "./analytics-view";

afterEach(() => vi.unstubAllGlobals());

const WS = "ws-1";

function payload(overrides: Record<string, unknown> = {}) {
  return {
    days: 7,
    questions_by_day: [
      { date: "2026-11-22", count: 4 }, // the rolling window's oldest bucket
      { date: "2026-11-29", count: 6 },
    ],
    statuses: { answered: 7, abstained: 2, blocked: 1, error: 0 },
    latency_ms: { p50: 2140.4, p95: 11869.9 },
    ttft_ms: { p50: 1380, p95: 4238 },
    feedback: { up: 3, down: 1 },
    guardrails: [{ name: "prompt_injection", action: "block", count: 1 }],
    top_documents: [{ document_id: "d1", title: "Flight Operations Safety Manual", citations: 5 }],
    documents: { queued: 0, processing: 0, ready: 21, partial: 0, failed: 0 },
    degraded_answers: 1,
    ...overrides,
  };
}

function setup(...responses: Response[]) {
  const urls: string[] = [];
  let call = 0;
  mockApi({
    [`GET /v1/workspaces/${WS}/analytics`]: (request) => {
      urls.push(request.url);
      return responses[Math.min(call++, responses.length - 1)];
    },
  });
  renderWithQuery(<AnalyticsView workspaceId={WS} />);
  return urls;
}

describe("AnalyticsView", () => {
  it("shows headline tiles", async () => {
    setup(json(200, payload()));
    const tiles = await screen.findByRole("region", { name: "Summary" });

    // Each tile is a named group in the bento grid.
    expect(within(within(tiles).getByRole("group", { name: "Questions" })).getByText("10")).toBeDefined();
    expect(within(tiles).getByText("70%")).toBeDefined(); // answered
    expect(within(tiles).getByText("2140 / 11870 ms")).toBeDefined();
    expect(within(tiles).getByText("3 up · 1 down")).toBeDefined();
  });

  it("charts questions per day with a table of the same numbers", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-29T12:00:00Z"));
    setup(json(200, payload()));

    // The whole period is charted, quiet days included; a 7-day rolling window spans 8 dates.
    expect(await screen.findByRole("img", { name: /^Questions per day: 10 questions over 8 days/ })).toBeDefined();
    expect(screen.getByRole("table", { name: "Questions per day" })).toBeDefined();
    vi.useRealTimers();
  });

  it("separates answered, abstained, blocked, failed and degraded answers", async () => {
    setup(json(200, payload()));
    const outcomes = await screen.findByRole("table", { name: "Answer outcomes" });

    expect(within(outcomes).getAllByRole("row").map((r) => r.textContent)).toEqual([
      "OutcomeAnswers",
      "Answered7",
      "Not enough evidence2",
      "Blocked by a guardrail1",
      "Failed0",
      "Degraded (reranker or tables skipped)1",
    ]);
  });

  it("changes the range", async () => {
    const urls = setup(json(200, payload()), json(200, payload({ days: 30 })));
    await screen.findByRole("region", { name: "Summary" });

    fireEvent.click(screen.getByRole("radio", { name: "30 days" }));

    await waitFor(() => expect(urls.some((u) => u.includes("days=30"))).toBe(true));
  });

  it("says so when the period has no questions", async () => {
    setup(
      json(
        200,
        payload({
          questions_by_day: [],
          statuses: { answered: 0, abstained: 0, blocked: 0, error: 0 },
          latency_ms: { p50: null, p95: null },
          ttft_ms: { p50: null, p95: null },
          feedback: { up: 0, down: 0 },
          degraded_answers: 0,
        }),
      ),
    );

    expect(await screen.findByText("No questions in the last 7 days.")).toBeDefined();
    expect(screen.queryByRole("img")).toBeNull();
    expect(screen.getByText("– / – ms")).toBeDefined();
  });

  it("offers a retry when the numbers cannot be loaded", async () => {
    setup(apiError(503, "unavailable", "Down."), json(200, payload()));

    fireEvent.click(await screen.findByRole("button", { name: "Try again" }));

    expect(await screen.findByRole("region", { name: "Summary" })).toBeDefined();
  });
});
