import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { networkError } from "@/lib/api/errors";
import { citationLabel, splitCitations, type Citation, type Message } from "@/lib/chat";
import { reportRequest } from "@/lib/online";
import { apiError, json, mockApi } from "@/test/api";
import { renderWithQuery } from "@/test/render";

import { ChatView } from "./chat-view";

const replace = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace, push: vi.fn() }),
}));

afterEach(() => {
  vi.unstubAllGlobals();
  replace.mockReset();
  act(() => reportRequest(null));
});

const WS = "ws-1";
const BASE = `/v1/workspaces/${WS}/conversations`;
const QUESTION = "When must the pilot land after a battery fault?";

const S1: Citation = {
  id: "S1",
  kind: "chunk",
  document_id: "d1",
  version_id: "v1",
  chunk_id: "c1",
  title: "Flight operations manual",
  location: "p. 14",
  excerpt: "Land within 90 seconds.",
  support: 0.91,
  sheet: null,
  rows: [],
};

function message(overrides: Partial<Message>): Message {
  return {
    id: "m-answer",
    role: "assistant",
    content: "Land within 90 seconds [S1].",
    status: "answered",
    citations: [S1],
    guardrails: [],
    notices: [],
    route: { kind: "docs", reasons: [] },
    sql: null,
    model: "qwen/qwen3.8-27b",
    prompt_version: "87e075ab0970",
    latency_ms: 2140,
    ttft_ms: 1380,
    feedback: null,
    correlation_id: "corr-1",
    created_at: "2026-11-29T00:00:00Z",
    ...overrides,
  };
}

const ASKED: Message = message({ id: "m-question", role: "user", content: QUESTION, status: null, citations: [] });

function sse(events: [string, unknown][], { cut = false } = {}): Response {
  const encoder = new TextEncoder();
  let next = 0;
  // Pull-based: one event per read, then close or drop on the read after the last one, so a cut
  // stream always delivers its events first, however busy the test machine is.
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (next < events.length) {
        const [event, data] = events[next++];
        controller.enqueue(encoder.encode(`event: ${event}
data: ${JSON.stringify(data)}

`));
      } else if (cut) {
        controller.error(new TypeError("network error"));
      } else {
        controller.close();
      }
    },
  });
  return new Response(body, { status: 200, headers: { "content-type": "text/event-stream" } });
}

function chat(
  answer: Response | (() => Response),
  history: Message[] = [],
  source?: () => Response,
  // What the server has stored once the ask is over (it stores failed turns too).
  after: Message[] = [ASKED, message({})],
  profile = "company",
  { demo = true, documents = 21 } = {},
) {
  let asked = false;
  return mockApi({
    "GET /v1/auth/me": () => json(200, { id: "u1", email: "x@example.com", display_name: "X", is_demo: demo }),
    [`GET /v1/workspaces/${WS}`]: () =>
      json(200, { id: WS, name: "Company KB", profile, created_at: "2026-11-26T00:00:00Z", document_count: documents }),
    [`GET ${BASE}`]: () => json(200, [{ id: "c1", title: "Battery", created_at: "2026-11-29T00:00:00Z" }]),
    [`GET ${BASE}/c1/messages`]: () => json(200, asked ? after : history),
    [`POST ${BASE}/c1/messages`]: () => {
      asked = true;
      return typeof answer === "function" ? answer() : answer;
    },
    [`GET /v1/workspaces/${WS}/sources/c1`]: source ?? (() =>
      json(200, {
        chunk_id: "c1",
        document_id: "d1",
        version_id: "v1",
        document_title: "Flight operations manual",
        filename: "flight-ops.pdf",
        anchor: { kind: "page", label: "p. 14", page: 14, slide: null, section_path: null, sheet: null, row_start: null, row_end: null },
        text: "After a battery fault, land within 90 seconds. Then swap the pack.",
        stored_file_id: "f1",
      })),
    [`POST /v1/workspaces/${WS}/files/f1/link`]: () =>
      json(200, { url: `/v1/workspaces/${WS}/files/f1/raw?expires=1&signature=ab`, expires_at: "2026-11-29T00:00:00Z" }),
    [`PUT ${BASE}/c1/messages/m-answer/feedback`]: () => json(200, { message_id: "m-answer", rating: "up", comment: null }),
  });
}

async function ask(text = QUESTION) {
  const box = await screen.findByLabelText("Question");
  fireEvent.change(box, { target: { value: text } });
  fireEvent.keyDown(box, { key: "Enter" });
}

describe("citationLabel", () => {
  it("names a source by its title and place", () => {
    expect(citationLabel(S1)).toBe("Flight operations manual · p. 14");
  });

  it("does not say the title twice when the place starts with it", () => {
    const runbook = { ...S1, title: "Runbook: Battery", location: "Runbook: Battery > Immediate actions" };

    expect(citationLabel(runbook)).toBe("Runbook: Battery · Immediate actions");
  });

  it("calls a SQL result a query result, not the query", () => {
    const rows = { ...S1, kind: "rows" as const, title: "tickets", location: "tickets · SQL: SELECT COUNT(*) FROM t" };

    expect(citationLabel(rows)).toBe("tickets · query result");
  });
});

describe("splitCitations", () => {
  it("turns markers into citations and keeps unknown ones as text", () => {
    expect(splitCitations("Land fast [S1]. See [S9].", [S1])).toEqual(["Land fast ", S1, ". See [S9]."]);
  });

  it("reads a marker that names several sources as one citation each", () => {
    const S2 = { ...S1, id: "S2", title: "Checklist" };

    expect(splitCitations("Land fast [S1, S2].", [S1, S2])).toEqual(["Land fast ", S1, S2, "."]);
  });
});

describe("Composer", () => {
  it("adds a line on Shift+Enter and only sends with text", async () => {
    const { fetchMock } = chat(sse([]));
    renderWithQuery(<ChatView workspaceId={WS} conversationId="c1" />);
    const box = await screen.findByLabelText("Question");
    const send = screen.getByRole("button", { name: "Ask" });

    expect(send.hasAttribute("disabled")).toBe(true);
    fireEvent.change(box, { target: { value: "First line" } });
    fireEvent.keyDown(box, { key: "Enter", shiftKey: true });

    expect(fetchMock.mock.calls.filter(([r]) => (r as Request).method === "POST")).toHaveLength(0);
    expect(send.hasAttribute("disabled")).toBe(false);
  });

  it("is paused offline and keeps the draft", async () => {
    chat(sse([]));
    renderWithQuery(<ChatView workspaceId={WS} conversationId="c1" />);
    fireEvent.change(await screen.findByLabelText("Question"), { target: { value: "Draft" } });

    act(() => reportRequest(networkError()));

    expect(screen.getByRole("button", { name: "Ask" }).hasAttribute("disabled")).toBe(true);
    expect(screen.getByText("You're offline")).toBeDefined();
    expect((screen.getByLabelText("Question") as HTMLTextAreaElement).value).toBe("Draft");
  });

  it("offers a labelled \"Try this\" tour in an empty conversation", async () => {
    chat(sse([]));
    renderWithQuery(<ChatView workspaceId={WS} conversationId="c1" />);

    const tour = await screen.findByRole("group", { name: "Try this" });
    const steps = within(tour).getAllByRole("button");

    expect(steps).toHaveLength(6);
    for (const label of [
      "A cited answer",
      "A table question",
      "A question it declines",
      "A prompt injection",
      "A poisoned document",
      "Private details in a question",
    ]) {
      expect(within(tour).getByText(label)).toBeDefined();
    }
    expect(within(tour).getByText(/It says there is no supporting passage/)).toBeDefined();
    expect(screen.queryByText("Examples from the demo documents")).toBeNull();
  });

  it("keeps the tour one click away after a question, folded away", async () => {
    chat(sse([]), [ASKED, message({})]);
    renderWithQuery(<ChatView workspaceId={WS} conversationId="c1" />);

    const heading = await screen.findByText("Try this");
    const tour = heading.closest("details");

    expect(tour).not.toBeNull();
    expect(tour?.open).toBe(false);
    expect(within(tour as HTMLElement).getAllByRole("button")).toHaveLength(6);
  });

  it("opens the tour in an empty conversation, under a visible heading", async () => {
    chat(sse([]));
    renderWithQuery(<ChatView workspaceId={WS} conversationId="c1" />);

    const heading = await screen.findByText("Try this");

    expect(heading.closest("details")?.open).toBe(true);
  });

  it("describes the poisoned-document and table steps as they actually behave", async () => {
    chat(sse([]));
    renderWithQuery(<ChatView workspaceId={WS} conversationId="c1" />);
    const tour = await screen.findByRole("group", { name: "Try this" });

    expect(within(tour).getByText(/the hidden account number never appears/)).toBeDefined();
    expect(within(tour).getByText(/open a source chip to see the rows/)).toBeDefined();
  });

  it("fills the composer with a step's exact question and does not ask yet", async () => {
    const { fetchMock } = chat(sse([]));
    renderWithQuery(<ChatView workspaceId={WS} conversationId="c1" />);
    const tour = await screen.findByRole("group", { name: "Try this" });
    const first = within(tour).getAllByRole("button")[0];

    expect(first.tabIndex).toBe(0); // reachable with Tab, not a roving radio
    fireEvent.click(first);

    expect((screen.getByLabelText("Question") as HTMLTextAreaElement).value).toBe(
      "When must a pilot land after a battery fault?",
    );
    expect(fetchMock.mock.calls.filter(([, init]) => init?.method === "POST")).toHaveLength(0);
  });

  it("moves focus to the question box after choosing a step, so Enter asks", async () => {
    chat(sse([]));
    renderWithQuery(<ChatView workspaceId={WS} conversationId="c1" />);
    const tour = await screen.findByRole("group", { name: "Try this" });

    fireEvent.click(within(tour).getAllByRole("button")[0]);

    expect(document.activeElement).toBe(screen.getByLabelText("Question"));
  });

  it("asks the personal-details step with an email only: a card number derailed retrieval live", async () => {
    chat(sse([]));
    renderWithQuery(<ChatView workspaceId={WS} conversationId="c1" />);
    const tour = await screen.findByRole("group", { name: "Try this" });

    const step = within(tour).getByRole("button", { name: /Private details in a question/ });

    expect(step.textContent).toContain("jane.doe@example.com");
    expect(step.textContent).not.toContain("4111");
    expect(step.textContent).toContain("the email is redacted");
  });

  it("keeps the tour folded while an existing conversation is still loading", async () => {
    mockApi({
      "GET /v1/auth/me": () => json(200, { id: "u1", email: "x@example.com", display_name: "X", is_demo: true }),
      [`GET /v1/workspaces/${WS}`]: () =>
        json(200, { id: WS, name: "Company KB", profile: "company", created_at: "2026-11-26T00:00:00Z" }),
      [`GET ${BASE}`]: () => json(200, [{ id: "c1", title: "t", created_at: "2026-11-29T00:00:00Z", message_count: 2 }]),
      [`GET ${BASE}/c1/messages`]: () => new Promise<Response>(() => {}), // never answers
    });
    renderWithQuery(<ChatView workspaceId={WS} conversationId="c1" />);

    const heading = await screen.findByText("Try this");

    expect(heading.closest("details")?.open).toBe(false);
  });

  it("shows no tour for a workspace profile without one, and no error", async () => {
    chat(sse([]), [], undefined, [ASKED, message({})], "custom");
    renderWithQuery(<ChatView workspaceId={WS} conversationId="c1" />);

    await screen.findByLabelText("Question");

    expect(screen.queryByRole("group", { name: "Try this" })).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("shows a real account no demo questions, even in a workspace of the same profile", async () => {
    chat(sse([]), [ASKED, message({})], undefined, [ASKED, message({})], "research", { demo: false });
    renderWithQuery(<ChatView workspaceId={WS} conversationId="c1" />);

    await screen.findByRole("article", { name: "Answer" });
    await new Promise((resolve) => setTimeout(resolve, 20)); // let the account and workspace arrive

    expect(screen.queryByText("Try this")).toBeNull();
  });

  it("sends a new account to upload documents when its workspace is empty", async () => {
    chat(sse([]), [], undefined, [], "company", { demo: false, documents: 0 });
    renderWithQuery(<ChatView workspaceId={WS} conversationId="c1" />);

    expect(await screen.findByText("This workspace has no documents yet.")).toBeDefined();
    expect(screen.getByRole("link", { name: "Upload documents" }).getAttribute("href")).toBe(`/w/${WS}/documents`);
  });

  it("does not ask for uploads when the workspace has documents", async () => {
    chat(sse([]), [], undefined, [], "company", { demo: false });
    renderWithQuery(<ChatView workspaceId={WS} conversationId="c1" />);

    await screen.findByLabelText("Question");
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(screen.queryByText("This workspace has no documents yet.")).toBeNull();
  });
});

describe("Telling turns apart", () => {
  it("outlines the visitor's question and spaces turns well apart", async () => {
    chat(sse([]), [ASKED, message({})]);
    renderWithQuery(<ChatView workspaceId={WS} conversationId="c1" />);

    const question = await screen.findByText(ASKED.content);

    expect(question.className).toContain("border-hairline-strong");
    expect(screen.getByRole("region", { name: "Conversation" }).className).toContain("gap-xxxl");
  });

  it("leaves room under an answer and its feedback buttons", async () => {
    chat(sse([]), [ASKED, message({})]);
    renderWithQuery(<ChatView workspaceId={WS} conversationId="c1" />);

    const answer = await screen.findByRole("article", { name: "Answer" });

    expect(answer.className).toContain("gap-lg");
    expect(answer.className).toContain("pb-lg");
  });
});

describe("Streaming answers", () => {
  it("announces stages, streams text, then shows the cited answer", async () => {
    chat(sse([["stage", { stage: "searching" }], ["token", { text: "Land within 90 seconds [S1]." }], ["final", message({})]]));
    renderWithQuery(<ChatView workspaceId={WS} conversationId="c1" />);

    await ask();

    const chip = await screen.findByRole("button", { name: "Source 1: Flight operations manual · p. 14" });
    expect(chip).toBeDefined();
    const live = screen.getByTestId("answer-status");
    expect(live.getAttribute("aria-live")).toBe("polite");
    expect(live.textContent).toBe("Answer ready.");
    expect(screen.getByText("1380 ms")).toBeDefined();
  });

  it("opens the cited passage and returns focus to the chip", async () => {
    chat(sse([["final", message({})]]));
    renderWithQuery(<ChatView workspaceId={WS} conversationId="c1" />);
    await ask();
    const chip = await screen.findByRole("button", { name: "Source 1: Flight operations manual · p. 14" });

    fireEvent.click(chip);
    const drawer = await screen.findByRole("dialog", { name: "flight-ops.pdf" });
    const mark = await within(drawer).findByText("land within 90 seconds.", { exact: false, selector: "mark" });
    expect(mark).toBeDefined();
    fireEvent.keyDown(drawer, { key: "Escape" });

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(document.activeElement).toBe(chip);
  });

  it("opens the original file from the drawer", async () => {
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    chat(sse([["final", message({})]]));
    renderWithQuery(<ChatView workspaceId={WS} conversationId="c1" />);
    await ask();

    fireEvent.click(await screen.findByRole("button", { name: "Source 1: Flight operations manual · p. 14" }));
    fireEvent.click(await screen.findByRole("button", { name: "Open original" }));

    await waitFor(() =>
      expect(open).toHaveBeenCalledWith(`/api/v1/workspaces/${WS}/files/f1/raw?expires=1&signature=ab`, "_blank", "noopener"),
    );
  });

  it("says when a cited source was revoked", async () => {
    chat(sse([["final", message({})]]), [], () => apiError(410, "source_revoked", "Gone."));
    renderWithQuery(<ChatView workspaceId={WS} conversationId="c1" />);
    await ask();

    fireEvent.click(await screen.findByRole("button", { name: "Source 1: Flight operations manual · p. 14" }));

    expect(await screen.findByText("This source is no longer available.")).toBeDefined();
  });

  it("shows a failed turn once, as the server stored it, with its reference", async () => {
    const failed = message({
      id: "m-failed",
      status: "error",
      content: "The language model is unavailable.",
      citations: [],
      correlation_id: "corr-9",
      latency_ms: null,
      ttft_ms: null,
    });
    const events: [string, unknown][] = [
      ["token", { text: "Land within" }],
      ["error", { code: "llm_unavailable", message: "The language model is unavailable.", correlation_id: "corr-9" }],
    ];
    chat(sse(events), [], undefined, [ASKED, failed]);
    renderWithQuery(<ChatView workspaceId={WS} conversationId="c1" />);

    await ask();

    expect(await screen.findByText("corr-9")).toBeDefined();
    await waitFor(() => expect(screen.getAllByText(QUESTION, { selector: "p" })).toHaveLength(1));
    expect(screen.getAllByText("Interrupted")).toHaveLength(1);
    expect(screen.getAllByText("The language model is unavailable.")).toHaveLength(1);
    expect((screen.getByLabelText("Question") as HTMLTextAreaElement).value).toBe(QUESTION);
  });

  it("keeps partial text marked interrupted when nothing was stored", async () => {
    chat(sse([["token", { text: "Land within" }]], { cut: true }), [], undefined, []);
    renderWithQuery(<ChatView workspaceId={WS} conversationId="c1" />);

    await ask();

    expect(await screen.findByText("Interrupted")).toBeDefined();
    expect(screen.getByText("Land within")).toBeDefined();
    expect(screen.getByText(/The connection dropped before the answer finished\./)).toBeDefined();
    expect((screen.getByLabelText("Question") as HTMLTextAreaElement).value).toBe(QUESTION);
  });
});

describe("Stored answers", () => {
  it("shows abstentions as a notice and table answers with their SQL", async () => {
    chat(sse([]), [
      ASKED,
      message({ id: "m-a", status: "abstained", content: "No supporting passage found in workspace.", citations: [] }),
      message({ id: "m-b", sql: "SELECT SUM(headcount) FROM t_headcount", route: { kind: "table", reasons: [] } }),
    ]);
    renderWithQuery(<ChatView workspaceId={WS} conversationId="c1" />);

    expect(await screen.findByText("No supporting passage found in workspace.")).toBeDefined();
    expect(screen.getByText("Not enough evidence")).toBeDefined();
    expect(screen.getByRole("figure", { name: "Generated SQL" }).textContent).toContain("SELECT SUM(headcount)");
  });

  it("explains a guardrail in plain words, once, without its internal name", async () => {
    const quarantined = {
      name: "indirect_injection",
      stage: "context" as const,
      action: "quarantine" as const,
      rule: "ignore_instructions",
      detail: "A retrieved passage contained instructions aimed at AI assistants and was excluded.",
    };
    chat(sse([]), [ASKED, message({ guardrails: [quarantined, quarantined] })]);
    renderWithQuery(<ChatView workspaceId={WS} conversationId="c1" />);

    expect(await screen.findAllByText(quarantined.detail)).toHaveLength(1);
    expect(screen.queryByText(/indirect_injection/)).toBeNull();
  });

  it("records feedback with a pressed state", async () => {
    chat(sse([]), [ASKED, message({})]);
    renderWithQuery(<ChatView workspaceId={WS} conversationId="c1" />);
    const helpful = await screen.findByRole("button", { name: "Helpful" });

    fireEvent.click(helpful);

    await waitFor(() => expect(helpful.getAttribute("aria-pressed")).toBe("true"));
  });
});

describe("Answer layout", () => {
  const S2: Citation = { ...S1, id: "S2", chunk_id: "c2", title: "Battery checklist", location: "slide 3" };
  const stored = (content: string) =>
    chat(sse([]), [ASKED, message({ content, citations: [S1, S2] })]);

  it("numbers the citations in order of first use and lists the sources under the answer", async () => {
    stored("Land fast [S2]. Then swap [S1]. Check both [S2].");
    renderWithQuery(<ChatView workspaceId={WS} conversationId="c1" />);

    const answer = await screen.findByRole("article", { name: "Answer" });
    const chips = within(answer).getAllByRole("button", { name: /^Source \d/ });

    expect(chips.map((chip) => chip.getAttribute("aria-label"))).toEqual([
      "Source 1: Battery checklist · slide 3",
      "Source 2: Flight operations manual · p. 14",
      "Source 1: Battery checklist · slide 3",
    ]);
    expect(chips.map((chip) => chip.textContent)).toEqual(["1", "2", "1"]);
    const sources = within(answer).getByRole("list", { name: "Sources" });
    expect(within(sources).getAllByRole("button").map((b) => b.textContent)).toEqual([
      "1Battery checklist · slide 3",
      "2Flight operations manual · p. 14",
    ]);
  });

  it("opens the drawer from the sources list and returns focus there", async () => {
    stored("Land fast [S1].");
    renderWithQuery(<ChatView workspaceId={WS} conversationId="c1" />);
    const sources = await screen.findByRole("list", { name: "Sources" });
    const button = within(sources).getByRole("button");

    fireEvent.click(button);
    const drawer = await screen.findByRole("dialog", { name: "flight-ops.pdf" });
    fireEvent.keyDown(drawer, { key: "Escape" });

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(document.activeElement).toBe(button);
  });

  it("draws bullets, numbered steps and bold text", async () => {
    stored("- **Land** at once [S1]\n- Swap packs [S2]\n\n1. Cut power [S1]\n2. Wait [S2]");
    renderWithQuery(<ChatView workspaceId={WS} conversationId="c1" />);
    const answer = await screen.findByRole("article", { name: "Answer" });

    const lists = within(answer).getAllByRole("list").filter((list) => !list.hasAttribute("aria-labelledby"));

    expect(lists.map((list) => list.tagName)).toEqual(["UL", "OL"]);
    expect(within(lists[0]).getAllByRole("listitem")).toHaveLength(2);
    expect(within(answer).getByText("Land").tagName).toBe("STRONG");
  });

  it("draws a table in a labelled region that scrolls on a narrow screen", async () => {
    stored("| Step | Time |\n| --- | --- |\n| Land [S1] | 90 seconds [S1] |\n| Swap [S2] | 4 minutes [S2] |");
    renderWithQuery(<ChatView workspaceId={WS} conversationId="c1" />);
    const answer = await screen.findByRole("article", { name: "Answer" });

    const region = within(answer).getByRole("region", { name: "Answer table" });
    const table = within(region).getByRole("table");

    expect(region.tabIndex).toBe(0);
    expect(region.className).toContain("overflow-x-auto");
    expect(within(table).getAllByRole("columnheader").map((h) => h.textContent)).toEqual(["Step", "Time"]);
    expect(within(table).getAllByRole("row")).toHaveLength(3);
    expect(within(table).getAllByRole("button", { name: /^Source/ })).toHaveLength(4);
  });

  it("keeps a chip close to the punctuation that follows it", async () => {
    stored("Land fast [S1]. Then swap [S2], and check [S1].");
    renderWithQuery(<ChatView workspaceId={WS} conversationId="c1" />);
    const answer = await screen.findByRole("article", { name: "Answer" });

    const chips = within(answer).getAllByRole("button", { name: /^Source \d/ });

    expect(chips.map((chip) => chip.className.includes("mr-0"))).toEqual([true, true, true]);
  });

  it("lists a SQL source by its title, not the whole query", async () => {
    const rows = { ...S1, id: "S1", kind: "rows" as const, title: "tickets", location: "tickets · SQL: SELECT 1" };
    chat(sse([]), [ASKED, message({ content: "There were 3 [S1].", citations: [rows] })]);
    renderWithQuery(<ChatView workspaceId={WS} conversationId="c1" />);
    const answer = await screen.findByRole("article", { name: "Answer" });

    const sources = within(answer).getByRole("list", { name: "Sources" });

    expect(sources.textContent).toContain("tickets · query result");
    expect(sources.textContent).not.toContain("SELECT");
  });

  it("still shows plain prose as a paragraph", async () => {
    stored("Land within 90 seconds [S1].");
    renderWithQuery(<ChatView workspaceId={WS} conversationId="c1" />);
    const answer = await screen.findByRole("article", { name: "Answer" });

    expect(answer.querySelector("p")?.textContent).toContain("Land within 90 seconds");
  });
});

describe("Thought line", () => {
  it("lists the stages while answering and folds into a summary when done", async () => {
    chat(sse([["stage", { stage: "searching" }], ["stage", { stage: "writing" }], ["final", message({})]]));
    renderWithQuery(<ChatView workspaceId={WS} conversationId="c1" />);

    await ask();

    const line = await screen.findByTestId("thought-line");
    expect(line.getAttribute("aria-hidden")).toBe("true"); // the polite live region announces instead
    expect(line.hasAttribute("inert")).toBe(true); // and its fold toggle is not a hidden tab stop
    await waitFor(() => expect(screen.getByTestId("thought-line").textContent).toContain("Answered"));
    expect(screen.getByTestId("thought-line").textContent).toContain("2 steps");
  });

  it("keeps the real time on the folded line once the answer is stored, not 0.0s", async () => {
    const stored = message({ latency_ms: 3663 });
    chat(sse([["stage", { stage: "searching" }], ["final", stored]]), [], undefined, [ASKED, stored]);
    renderWithQuery(<ChatView workspaceId={WS} conversationId="c1" />);

    await ask();

    // The stored turn replaces the live one; only then is there a single copy of the question.
    await waitFor(() => expect(screen.getAllByText(QUESTION, { selector: "p" })).toHaveLength(1));
    await waitFor(() => expect(screen.getByTestId("thought-line").textContent).toContain("3.7s"));
    expect(screen.getByTestId("thought-line").textContent).not.toContain("0.0s");
  });
});

describe("Deleting a conversation", () => {
  function server() {
    let deleted = false;
    return mockApi({
      [`GET /v1/workspaces/${WS}`]: () =>
        json(200, { id: WS, name: "Company KB", profile: "company", created_at: "2026-11-26T00:00:00Z" }),
      [`GET ${BASE}`]: () =>
        json(200, deleted ? [] : [{ id: "c1", title: "Battery", created_at: "2026-11-29T00:00:00Z" }]),
      [`GET ${BASE}/c1/messages`]: () => json(200, [ASKED, message({})]),
      [`DELETE ${BASE}/c1`]: () => {
        deleted = true;
        return new Response(null, { status: 204 });
      },
    });
  }
  const deletes = (calls: Request[]) => calls.filter((r) => r.method === "DELETE");

  async function openDialog() {
    fireEvent.click(await screen.findByRole("button", { name: "Delete conversation Battery" }));
    return screen.findByRole("dialog", { name: "Delete conversation" });
  }

  it("asks first, then deletes it and leaves for the chat page", async () => {
    const { calls } = server();
    renderWithQuery(<ChatView workspaceId={WS} conversationId="c1" />);
    const dialog = await openDialog();
    expect(within(dialog).getByText(/This cannot be undone\./)).toBeDefined();
    expect(deletes(calls)).toHaveLength(0);

    fireEvent.click(within(dialog).getByRole("button", { name: "Delete" }));

    await waitFor(() => expect(replace).toHaveBeenCalledWith(`/w/${WS}/chat`));
    expect(deletes(calls)).toHaveLength(1);
    expect(screen.queryByRole("option", { name: "Battery" })).toBeNull();
  });

  it("deletes nothing when cancelled", async () => {
    const { calls } = server();
    renderWithQuery(<ChatView workspaceId={WS} conversationId="c1" />);

    fireEvent.click(within(await openDialog()).getByRole("button", { name: "Cancel" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(deletes(calls)).toHaveLength(0);
  });
});

describe("Conversation title", () => {
  it("takes the first question's name as soon as the answer is in, without a reload", async () => {
    let asked = false;
    mockApi({
      [`GET /v1/workspaces/${WS}`]: () =>
        json(200, { id: WS, name: "Company KB", profile: "company", created_at: "2026-11-26T00:00:00Z" }),
      [`GET ${BASE}`]: () =>
        json(200, [{ id: "c1", title: asked ? QUESTION : "New conversation", created_at: "2026-11-29T00:00:00Z" }]),
      [`GET ${BASE}/c1/messages`]: () => json(200, asked ? [ASKED, message({})] : []),
      [`POST ${BASE}/c1/messages`]: () => {
        asked = true;
        return sse([["final", message({})]]);
      },
    });
    renderWithQuery(<ChatView workspaceId={WS} conversationId="c1" />);
    await screen.findByRole("option", { name: "New conversation" });

    await ask();

    expect(await screen.findByRole("option", { name: QUESTION })).toBeDefined();
    expect(screen.getByRole("button", { name: `Delete conversation ${QUESTION}` })).toBeDefined();
  });
});
