import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { apiError, json, mockApi } from "@/test/api";
import { renderWithQuery } from "@/test/render";

import { OperatorView } from "./operator-view";

vi.mock("next/link", () => ({
  default: ({ href, children, ...props }: { href: string; children: ReactNode }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));
afterEach(() => vi.unstubAllGlobals());

const score = (mean: number, ci_low: number, ci_high: number, n: number) => ({ mean, ci_low, ci_high, n });

function overview(overrides: Record<string, unknown> = {}) {
  return {
    services: {
      database: { ok: true, latency_ms: 1.8 },
      vector_store: { ok: false, points: null },
      worker: { active_leases: 0, last_job_at: "2026-11-29T09:23:00Z", live_workers: 1, last_beat_at: "2026-11-29T09:24:00Z" },
      llm: { key_configured: true, cassettes: "off" },
    },
    queue: { queued: 2, running: 1, failed: 0 },
    models: [
      { model: "qwen/qwen3.8-27b", purpose: "answer", calls_24h: 12, errors_24h: 1, rate_limited_24h: 2, tokens_today: 50_000, tokens_per_day_limit: 200_000 },
    ],
    answers_24h: { answered: 9, abstained: 2, blocked: 1, error: 0 },
    latest_eval: {
      created_at: "2026-11-28T14:02:31+00:00",
      git_sha: "875ff1524cbb8a83",
      domains: {
        company: {
          recall_at_5: score(0.92, 0.8, 1, 33),
          mrr_at_10: score(0.847, 0.75, 0.93, 33),
          ndcg_at_10: score(0.88, 0.8, 0.95, 33),
          faithfulness: score(0.817, 0.65, 0.95, 10),
          citation_precision: score(1, 1, 1, 10),
          abstention_recall: score(1, 1, 1, 10),
          false_abstention_rate: score(0, 0, 0.1, 10),
        },
        research: {
          recall_at_5: score(0.806, 0.7, 0.9, 33),
          mrr_at_10: score(0.581, 0.5, 0.64, 33),
          faithfulness: score(1, 1, 1, 10),
          sentence_coverage: score(0.73, 0.55, 0.9, 10),
        },
      },
    },
    ...overrides,
  };
}

describe("OperatorView", () => {
  it("reports each service with an icon and text, never healthy when a check failed", async () => {
    mockApi({ "GET /v1/operator/overview": () => json(200, overview()) });
    renderWithQuery(<OperatorView />);
    const services = await screen.findByRole("region", { name: "Services" });

    expect(within(services).getByRole("group", { name: "Database" }).textContent).toContain("Healthy");
    expect(within(services).getByRole("group", { name: "Vector store" }).textContent).toContain("Unavailable");
    expect(within(services).getByRole("group", { name: "Language model" }).textContent).toContain("Key configured");
    expect(within(services).getByRole("group", { name: "Worker" }).textContent).toContain("Healthy");
  });

  it("shows the worker as unavailable when no heartbeat is recent", async () => {
    const services = overview().services;
    mockApi({
      "GET /v1/operator/overview": () =>
        json(200, overview({ services: { ...services, worker: { ...services.worker, live_workers: 0 } } })),
    });
    renderWithQuery(<OperatorView />);
    const worker = await screen.findByRole("group", { name: "Worker" });

    expect(worker.textContent).toContain("Unavailable");
    expect(worker.textContent).toContain("last beat");
  });

  it("shows token use against the free-tier daily limit", async () => {
    mockApi({ "GET /v1/operator/overview": () => json(200, overview()) });
    renderWithQuery(<OperatorView />);
    const models = await screen.findByRole("table", { name: "Model usage" });

    expect(within(models).getByText("qwen/qwen3.8-27b")).toBeDefined();
    expect(within(models).getByText("50,000 / 200,000 (25%)")).toBeDefined();
  });

  it("compares the latest evaluation per domain and exports it", async () => {
    const createObjectURL = vi.fn(() => "blob:eval");
    vi.stubGlobal("URL", Object.assign(URL, { createObjectURL, revokeObjectURL: vi.fn() }));
    mockApi({ "GET /v1/operator/overview": () => json(200, overview()) });
    renderWithQuery(<OperatorView />);

    const company = await screen.findByRole("article", { name: "company" });
    expect(within(company).getByText("0.920")).toBeDefined();
    expect(screen.getByText(/875ff1524cbb/)).toBeDefined();

    fireEvent.click(screen.getByRole("button", { name: "Export JSON" }));
    expect(createObjectURL).toHaveBeenCalled();
  });

  it("is named Under the hood and says what it shows", async () => {
    mockApi({ "GET /v1/operator/overview": () => json(200, overview()) });
    renderWithQuery(<OperatorView />);

    expect(await screen.findByRole("heading", { level: 1, name: "Under the hood" })).toBeDefined();
    expect(screen.getByText(/including where it falls short/)).toBeDefined();
  });

  it("shows each score with its interval, sample size and an honest verdict", async () => {
    mockApi({ "GET /v1/operator/overview": () => json(200, overview()) });
    renderWithQuery(<OperatorView />);
    const company = await screen.findByRole("article", { name: "company" });

    const recall = within(company).getByRole("group", { name: "Recall@5" });
    expect(recall.textContent).toContain("0.920");
    expect(recall.textContent).toContain("0.80–1.00 · n = 33");
    expect(recall.textContent).toContain("Meets target · 0.80");

    const faithfulness = within(company).getByRole("group", { name: "Faithfulness" });
    expect(faithfulness.textContent).toContain("Below target · 0.85 · within noise");

    expect(within(company).getByRole("group", { name: "False abstentions" }).textContent).toContain(
      "Meets target · at most 0.10",
    );

    fireEvent.click(screen.getByRole("radio", { name: "Research" }));
    const research = await screen.findByRole("article", { name: "research" });
    const mrr = within(research).getByRole("group", { name: "MRR@10" });
    expect(mrr.textContent).toContain("Below target · 0.65");
    expect(mrr.textContent).not.toContain("within noise");
    expect(within(research).getByRole("group", { name: "Sentence coverage" }).textContent).toContain(
      "Below target · 0.95",
    );
  });

  it("groups the scores into retrieval, answer and safety cards", async () => {
    mockApi({ "GET /v1/operator/overview": () => json(200, overview()) });
    renderWithQuery(<OperatorView />);
    const company = await screen.findByRole("article", { name: "company" });

    const group = (title: string) => within(company).getByRole("region", { name: title });

    expect(within(group("Retrieval")).getByRole("group", { name: "Recall@5" })).toBeDefined();
    expect(within(group("Retrieval")).getByRole("group", { name: "nDCG@10" })).toBeDefined();
    expect(within(group("Answers")).getByRole("group", { name: "Faithfulness" })).toBeDefined();
    expect(within(group("Answers")).getByRole("group", { name: "Citation precision" })).toBeDefined();
    expect(within(group("Safety")).getByRole("group", { name: "Abstention recall" })).toBeDefined();
    expect(within(group("Safety")).getByRole("group", { name: "False abstentions" })).toBeDefined();
  });

  it("shows one collection at a time, and no card for a group the report has no scores for", async () => {
    mockApi({ "GET /v1/operator/overview": () => json(200, overview()) });
    renderWithQuery(<OperatorView />);
    await screen.findByRole("article", { name: "company" });

    expect(screen.queryByRole("article", { name: "research" })).toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: "Research" }));

    const research = await screen.findByRole("article", { name: "research" });
    expect(screen.queryByRole("article", { name: "company" })).toBeNull();
    expect(within(research).queryByRole("region", { name: "Safety" })).toBeNull();
  });

  it("shows metrics without a target, with no verdict", async () => {
    mockApi({ "GET /v1/operator/overview": () => json(200, overview()) });
    renderWithQuery(<OperatorView />);
    const company = await screen.findByRole("article", { name: "company" });

    const ndcg = within(company).getByRole("group", { name: "nDCG@10" });

    expect(ndcg.textContent).toContain("0.880");
    expect(ndcg.textContent).not.toContain("target");
  });

  it("explains what held-out means and links the full report", async () => {
    mockApi({ "GET /v1/operator/overview": () => json(200, overview()) });
    renderWithQuery(<OperatorView />);

    expect(await screen.findByText(/questions the system was not tuned on/)).toBeDefined();
    expect(screen.getByText(/samples are small/)).toBeDefined();
    expect(screen.getByText(/answer prompt was chosen on most of these answer questions/)).toBeDefined();
    const link = screen.getByRole("link", { name: "Read the full evaluation report" });
    expect(link.getAttribute("href")).toBe("https://github.com/iamathulm/provenance/blob/main/docs/eval-report.md");
  });

  it("says the free model quota is shared by every visitor", async () => {
    mockApi({ "GET /v1/operator/overview": () => json(200, overview()) });
    renderWithQuery(<OperatorView />);

    expect(await screen.findByText("The free Groq quota is shared by every visitor.")).toBeDefined();
  });

  it("explains missing evaluation reports", async () => {
    mockApi({ "GET /v1/operator/overview": () => json(200, overview({ latest_eval: null })) });
    renderWithQuery(<OperatorView />);

    expect(await screen.findByText(/No evaluation reports yet\./)).toBeDefined();
  });

  it("tells non-operators the page is not for them", async () => {
    mockApi({ "GET /v1/operator/overview": () => apiError(403, "forbidden", "The operator view is limited to operator accounts.") });
    renderWithQuery(<OperatorView />);

    expect(await screen.findByText("The operator view is for operator accounts.")).toBeDefined();
    expect(screen.getByRole("link", { name: "Back to your workspaces" }).getAttribute("href")).toBe("/workspaces");
  });
});

describe("OperatorView freshness", () => {
  it("stops claiming Healthy once a refresh fails", async () => {
    let fail = false;
    mockApi({
      "GET /v1/operator/overview": () => (fail ? apiError(503, "unavailable", "Down.") : json(200, overview())),
    });
    const { client } = renderWithQuery(<OperatorView />);
    const services = await screen.findByRole("region", { name: "Services" });
    expect(within(services).getByRole("group", { name: "Database" }).textContent).toContain("Healthy");

    fail = true;
    await act(() => client.refetchQueries({ queryKey: ["operator"] }));

    await waitFor(() =>
      expect(within(services).getByRole("group", { name: "Database" }).textContent).toContain("Unknown"),
    );
    expect(screen.getByRole("alert").textContent).toContain("could not be refreshed");
    expect(screen.getByText(/Checked at/)).toBeDefined();
  });
});
