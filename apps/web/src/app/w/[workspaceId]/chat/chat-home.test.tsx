import { act, screen, waitFor } from "@testing-library/react";
import { Activity, StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { json, mockApi } from "@/test/api";
import { renderWithQuery } from "@/test/render";

import ChatHome from "./page";

const replace = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace, push: vi.fn() }),
  useParams: () => ({ workspaceId: "ws-1" }),
}));

const BASE = "/v1/workspaces/ws-1/conversations";
const DEMO = { id: "u1", email: "demo@provenance.local", display_name: "Demo" };
const MAYA = { id: "u2", email: "maya@example.com", display_name: "Maya" };
const conversation = (id: string, count: number) => ({
  id,
  title: "t",
  created_at: "2026-12-03T00:00:00Z",
  message_count: count,
});

beforeEach(() => replace.mockReset());
afterEach(() => vi.unstubAllGlobals());

async function opens(path: string) {
  await waitFor(() => expect(replace).toHaveBeenCalledWith(path));
  await act(async () => {});
}

describe("ChatHome", () => {
  it("says it is starting a conversation while it works, instead of a blank page", () => {
    mockApi({
      "GET /v1/auth/me": () => new Promise<Response>(() => {}),
      [`GET ${BASE}`]: () => new Promise<Response>(() => {}),
    });
    renderWithQuery(<ChatHome />);

    expect(screen.getByRole("status").textContent).toContain("Starting a conversation");
  });

  it("opens a regular user's latest conversation", async () => {
    mockApi({
      "GET /v1/auth/me": () => json(200, MAYA),
      [`GET ${BASE}`]: () => json(200, [conversation("c-latest", 3)]),
    });
    renderWithQuery(<ChatHome />);

    await opens("/w/ws-1/chat/c-latest");
  });

  it("opens the demo visit's latest conversation too: the server only lists that visit's own", async () => {
    const { calls } = mockApi({
      "GET /v1/auth/me": () => json(200, DEMO),
      [`GET ${BASE}`]: () => json(200, [conversation("c-mine", 3)]),
    });
    renderWithQuery(<ChatHome />);

    await opens("/w/ws-1/chat/c-mine");
    expect(calls.filter((c) => c.method === "POST")).toHaveLength(0);
  });

  it("creates the first conversation when there is none", async () => {
    mockApi({
      "GET /v1/auth/me": () => json(200, MAYA),
      [`GET ${BASE}`]: () => json(200, []),
      [`POST ${BASE}`]: () => json(201, conversation("c-first", 0)),
    });
    renderWithQuery(<ChatHome />);

    await opens("/w/ws-1/chat/c-first");
  });

  // The router keeps pages it has left alive (hidden) and shows the same instance again later.
  it("redirects again when the kept-alive page is shown a second time", async () => {
    mockApi({ [`GET ${BASE}`]: () => json(200, [conversation("c-latest", 3)]) });
    const page = (mode: "visible" | "hidden") => (
      <Activity mode={mode}>
        <ChatHome />
      </Activity>
    );
    const view = renderWithQuery(page("visible"));
    await opens("/w/ws-1/chat/c-latest");

    view.rerender(page("hidden"));
    replace.mockReset();
    view.rerender(page("visible"));

    await opens("/w/ws-1/chat/c-latest");
  });

  it("starts a new conversation after the last one was deleted", async () => {
    const { calls } = mockApi({
      [`GET ${BASE}`]: () => json(200, [conversation("c-only", 1)]),
      [`POST ${BASE}`]: () => json(201, conversation("c-new", 0)),
    });
    const page = (mode: "visible" | "hidden") => (
      <Activity mode={mode}>
        <ChatHome />
      </Activity>
    );
    const view = renderWithQuery(page("visible"));
    await opens("/w/ws-1/chat/c-only");

    view.rerender(page("hidden"));
    act(() => void view.client.setQueryData(["conversations", "ws-1"], []));
    view.rerender(page("visible"));

    await opens("/w/ws-1/chat/c-new");
    expect(calls.filter((c) => c.method === "POST")).toHaveLength(1);
  });

  it("creates only one conversation when effects run twice", async () => {
    const { calls } = mockApi({
      [`GET ${BASE}`]: () => json(200, []),
      [`POST ${BASE}`]: () => json(201, conversation("c-first", 0)),
    });
    const view = renderWithQuery(<span />);
    view.client.setQueryData(["conversations", "ws-1"], []);

    view.rerender(
      <StrictMode>
        <ChatHome />
      </StrictMode>,
    );

    await waitFor(() => expect(calls.filter((c) => c.method === "POST")).toHaveLength(1));
    await act(async () => {});
    expect(calls.filter((c) => c.method === "POST")).toHaveLength(1);
  });
});
