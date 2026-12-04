import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { networkError } from "@/lib/api/errors";
import { reportRequest } from "@/lib/online";
import { json, mockApi } from "@/test/api";
import { renderWithQuery } from "@/test/render";

import { WorkspaceGrid } from "./workspace-grid";

const push = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace: vi.fn() }),
  usePathname: () => "/workspaces",
}));
vi.mock("next/link", () => ({
  default: ({ href, children, ...props }: { href: string; children: ReactNode }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

const PROFILES = [
  { name: "company", display_name: "Company documents", description: "Policies and specs." },
  { name: "research", display_name: "Research papers", description: "Long-form papers." },
];

beforeEach(() => push.mockReset());
afterEach(() => {
  vi.unstubAllGlobals();
  act(() => reportRequest(null));
});

describe("WorkspaceGrid", () => {
  it("lists workspaces as tiles linking to them", async () => {
    mockApi({
      "GET /v1/workspaces": () =>
        json(200, [{ id: "ws-1", name: "Company KB", profile: "company", created_at: "2026-11-26T00:00:00Z" }]),
      "GET /v1/profiles": () => json(200, PROFILES),
    });
    renderWithQuery(<WorkspaceGrid />);

    const tile = await screen.findByRole("link", { name: /Company KB/ });

    expect(tile.getAttribute("href")).toBe("/w/ws-1");
    expect(tile.textContent).toContain("Company documents");
  });

  it("explains privacy and offers one primary action when there are none", async () => {
    mockApi({
      "GET /v1/auth/me": () => json(200, { id: "u2", email: "maya@example.com", display_name: "Maya" }),
      "GET /v1/workspaces": () => json(200, []),
      "GET /v1/profiles": () => json(200, PROFILES),
    });
    renderWithQuery(<WorkspaceGrid />);

    expect(await screen.findByText("Workspaces are private to you.")).toBeDefined();
    expect(screen.getAllByRole("button", { name: "Create workspace" })).toHaveLength(1);
  });

  it("says the demo workspaces are shared, not private", async () => {
    mockApi({
      "GET /v1/auth/me": () => json(200, { id: "u1", email: "demo@provenance.local", display_name: "Demo" }),
      "GET /v1/workspaces": () => json(200, []),
      "GET /v1/profiles": () => json(200, PROFILES),
    });
    renderWithQuery(<WorkspaceGrid />);

    expect(await screen.findByText("Demo workspaces are shared with everyone trying the demo.")).toBeDefined();
    expect(screen.queryByText("Workspaces are private to you.")).toBeNull();
  });

  it("sends a demo visitor to sign in to create a workspace instead of opening the dialog", async () => {
    mockApi({
      "GET /v1/auth/me": () => json(200, { id: "u1", email: "demo@provenance.local", display_name: "Demo" }),
      "GET /v1/workspaces": () => json(200, []),
      "GET /v1/profiles": () => json(200, PROFILES),
    });
    renderWithQuery(<WorkspaceGrid />);

    const link = await screen.findByRole("link", { name: "Sign in to create a workspace" });

    expect(link.getAttribute("href")).toBe("/sign-in?next=%2Fworkspaces&reason=create");
    expect(screen.queryByRole("button", { name: "Create workspace" })).toBeNull();
  });

  it("shows how many files each workspace holds", async () => {
    mockApi({
      "GET /v1/auth/me": () => json(200, { id: "u2", email: "maya@example.com", display_name: "Maya" }),
      "GET /v1/workspaces": () =>
        json(200, [
          { id: "ws-1", name: "Company KB", profile: "company", created_at: "2026-11-26T00:00:00Z", document_count: 21 },
          { id: "ws-2", name: "One", profile: "company", created_at: "2026-11-26T00:00:00Z", document_count: 1 },
          { id: "ws-3", name: "Empty", profile: "company", created_at: "2026-11-26T00:00:00Z", document_count: 0 },
        ]),
      "GET /v1/profiles": () => json(200, PROFILES),
    });
    renderWithQuery(<WorkspaceGrid />);

    expect((await screen.findByRole("link", { name: /Company KB/ })).textContent).toContain("21 files");
    expect(screen.getByRole("link", { name: /One/ }).textContent).toContain("1 file");
    expect(screen.getByRole("link", { name: /One/ }).textContent).not.toContain("1 files");
    expect(screen.getByRole("link", { name: /Empty/ }).textContent).toContain("No files yet");
  });

  it("creates a workspace with a chosen profile and opens it", async () => {
    let sent: unknown;
    mockApi({
      "GET /v1/workspaces": () => json(200, []),
      "GET /v1/profiles": () => json(200, PROFILES),
      "POST /v1/workspaces": async (request) => {
        sent = await request.json();
        return json(201, { id: "ws-9", name: "Papers", profile: "research", created_at: "2026-11-29T00:00:00Z" });
      },
    });
    renderWithQuery(<WorkspaceGrid />);

    fireEvent.click(await screen.findByRole("button", { name: "Create workspace" }));
    fireEvent.click(screen.getByRole("button", { name: "Create" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Give the workspace a name.");

    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Papers" } });
    fireEvent.click(await screen.findByRole("radio", { name: "Research papers" }));
    fireEvent.click(screen.getByRole("button", { name: "Create" }));

    await waitFor(() => expect(push).toHaveBeenCalledWith("/w/ws-9/documents"));
    expect(sent).toEqual({ name: "Papers", profile: "research" });
    // The dialog closes itself: Next keeps the previous route mounted (hidden) after navigation.
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("pauses creation while offline", async () => {
    mockApi({
      "GET /v1/auth/me": () => json(200, { id: "u2", email: "maya@example.com", display_name: "Maya" }),
      "GET /v1/workspaces": () => json(200, []),
      "GET /v1/profiles": () => json(200, PROFILES),
    });
    renderWithQuery(<WorkspaceGrid />);
    await screen.findByText("Workspaces are private to you.");

    act(() => reportRequest(networkError()));

    expect(screen.getByRole("button", { name: "Create workspace" }).hasAttribute("disabled")).toBe(true);
    expect(screen.getByText("Creating a workspace is paused while you're offline.")).toBeDefined();
  });
});
