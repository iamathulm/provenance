import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { networkError } from "@/lib/api/errors";
import { reportRequest } from "@/lib/online";
import { json, mockApi } from "@/test/api";
import { renderWithQuery } from "@/test/render";

import { SearchExplorer } from "./search-explorer";

afterEach(() => {
  vi.unstubAllGlobals();
  act(() => reportRequest(null));
});

const WS = "ws-1";
const ANCHOR = { kind: "page", label: "p. 14", page: 14, slide: null, section_path: null, sheet: null, row_start: null, row_end: null };

function hit(rank: number, filename: string, rerank: number | null) {
  return {
    rank,
    chunk_id: `c${rank}`,
    document_id: `d${rank}`,
    version_id: `v${rank}`,
    document_title: filename,
    filename,
    anchor: ANCHOR,
    text: `Passage ${rank} about battery faults.`,
    scores: { dense_rank: rank, dense_score: 0.81, sparse_rank: null, sparse_score: null, fused_score: 0.032, rerank_score: rerank },
  };
}

function result(overrides: Record<string, unknown> = {}) {
  return {
    mode: "hybrid_rerank",
    rerank_mode: "flashrank",
    degraded: [],
    route: { kind: "docs", reasons: ["no aggregate wording and no table chunk near the top"] },
    timings_ms: { embed: 12.4, search: 30.1, rerank: 1180.2 },
    hits: [hit(1, "flight-ops.pdf", 0.94), hit(2, "runbook.txt", 0.41)],
    ...overrides,
  };
}

function setup(response = result()) {
  const sent: unknown[] = [];
  const api = mockApi({
    [`GET /v1/workspaces/${WS}/documents`]: () =>
      json(200, [
        { id: "d1", filename: "flight-ops.pdf", title: "flight-ops.pdf", latest_version: { status: "ready" } },
        { id: "d2", filename: "runbook.txt", title: "runbook.txt", latest_version: { status: "ready" } },
      ]),
    [`POST /v1/workspaces/${WS}/search`]: async (request) => {
      sent.push(await request.json());
      return json(200, response);
    },
  });
  renderWithQuery(<SearchExplorer workspaceId={WS} />);
  return { sent, ...api };
}

async function search(query = "battery fault") {
  fireEvent.change(screen.getByLabelText("Query"), { target: { value: query } });
  fireEvent.click(screen.getByRole("button", { name: "Search" }));
}

describe("SearchExplorer", () => {
  it("searches only with a query and keeps it while results load", async () => {
    setup();
    const button = screen.getByRole("button", { name: "Search" });
    expect(button.hasAttribute("disabled")).toBe(true);

    await search();

    expect(await screen.findByRole("listitem", { name: "1. flight-ops.pdf" })).toBeDefined();
    expect((screen.getByLabelText("Query") as HTMLInputElement).value).toBe("battery fault");
  });

  it("sends the chosen mode and document filter", async () => {
    const { sent } = setup();
    fireEvent.click(screen.getByRole("radio", { name: "Keyword" }));
    fireEvent.click(await screen.findByRole("checkbox", { name: "runbook.txt" }));

    await search();

    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toMatchObject({ query: "battery fault", mode: "sparse", document_ids: ["d2"] });
  });

  it("shows each hit with its anchor and excerpt, and diagnostics on request", async () => {
    setup();
    await search();
    const first = await screen.findByRole("listitem", { name: "1. flight-ops.pdf" });

    expect(within(first).getByText("p. 14")).toBeDefined();
    expect(within(first).getByText("Passage 1 about battery faults.")).toBeDefined();

    fireEvent.click(within(first).getByRole("button", { name: "Show diagnostics" }));
    const well = within(first).getByRole("figure", { name: "Ranking diagnostics" });
    expect(well.textContent).toContain("rerank   0.9400");
    expect(well.textContent).toContain("sparse   –");
  });

  it("labels a reranker fallback and still lists the results", async () => {
    setup(result({ rerank_mode: "rrf_fallback", degraded: ["rerank"] }));
    await search();

    expect((await screen.findByRole("status")).textContent).toContain(
      "Reranker unavailable — results in RRF order",
    );
    expect(screen.getAllByRole("listitem").length).toBe(2);
  });

  it("explains zero hits", async () => {
    setup(result({ hits: [] }));
    await search();

    expect(
      await screen.findByText("No passages matched. Try other words or switch to Keyword mode."),
    ).toBeDefined();
  });

  it("pauses searching while offline and keeps the query", async () => {
    setup();
    fireEvent.change(screen.getByLabelText("Query"), { target: { value: "battery" } });

    act(() => reportRequest(networkError()));

    expect(screen.getByRole("button", { name: "Search" }).hasAttribute("disabled")).toBe(true);
    expect((screen.getByLabelText("Query") as HTMLInputElement).value).toBe("battery");
  });
});

describe("SearchExplorer sources", () => {
  it("opens a hit's passage in the source drawer", async () => {
    const { fetchMock } = setup();
    const base = fetchMock.getMockImplementation();
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = input instanceof Request ? input.url : String(input);
      if (url.endsWith(`/v1/workspaces/${WS}/sources/c1`)) {
        return json(200, {
          chunk_id: "c1",
          document_id: "d1",
          version_id: "v1",
          document_title: "flight-ops.pdf",
          filename: "flight-ops.pdf",
          anchor: ANCHOR,
          text: "Passage 1 about battery faults.",
          stored_file_id: "f1",
        });
      }
      return base!(input, init);
    });
    await search();
    const first = await screen.findByRole("listitem", { name: "1. flight-ops.pdf" });

    fireEvent.click(within(first).getByRole("button", { name: "Open source" }));

    expect(await screen.findByRole("dialog", { name: "flight-ops.pdf" })).toBeDefined();
  });
});
