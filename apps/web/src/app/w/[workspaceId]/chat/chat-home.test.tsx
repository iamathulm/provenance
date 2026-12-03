import { act, screen, waitFor } from "@testing-library/react";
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

  it("starts a fresh conversation for the shared demo account when the latest has messages", async () => {
    const { calls } = mockApi({
      "GET /v1/auth/me": () => json(200, DEMO),
      [`GET ${BASE}`]: () => json(200, [conversation("c-old", 3)]),
      [`POST ${BASE}`]: () => json(201, conversation("c-new", 0)),
    });
    renderWithQuery(<ChatHome />);

    await opens("/w/ws-1/chat/c-new");
    expect(calls.filter((c) => c.method === "POST")).toHaveLength(1);
  });

  it("reuses the demo account's latest conversation when it is still empty", async () => {
    const { calls } = mockApi({
      "GET /v1/auth/me": () => json(200, DEMO),
      [`GET ${BASE}`]: () => json(200, [conversation("c-empty", 0)]),
    });
    renderWithQuery(<ChatHome />);

    await opens("/w/ws-1/chat/c-empty");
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
});
