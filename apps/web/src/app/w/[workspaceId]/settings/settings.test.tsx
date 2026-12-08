import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { json, mockApi } from "@/test/api";
import { renderWithQuery } from "@/test/render";

import { WorkspaceSettings } from "./workspace-settings";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
const replace = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace, push: vi.fn() }) }));
afterEach(() => {
  vi.unstubAllGlobals();
  replace.mockReset();
});

const WS = "ws-1";
const PROFILES = [
  { name: "company", display_name: "Company documents", description: "Policies and specs." },
  { name: "research", display_name: "Research papers", description: "Long-form papers." },
];

function setup() {
  const patches: unknown[] = [];
  let workspace = { id: WS, name: "Company KB", profile: "company", created_at: "2026-11-26T00:00:00Z" };
  mockApi({
    [`GET /v1/workspaces/${WS}`]: () => json(200, workspace),
    "GET /v1/profiles": () => json(200, PROFILES),
    [`GET /v1/workspaces/${WS}/documents`]: () =>
      json(200, [{ id: "d1", filename: "a.pdf", latest_version: { status: "ready" } }, { id: "d2", filename: "b.pdf", latest_version: { status: "ready" } }]),
    [`PATCH /v1/workspaces/${WS}`]: async (request) => {
      const body = await request.json();
      patches.push(body);
      workspace = { ...workspace, ...body };
      return json(200, workspace);
    },
  });
  renderWithQuery(<WorkspaceSettings workspaceId={WS} />);
  return patches;
}

describe("WorkspaceSettings", () => {
  it("renames the workspace", async () => {
    const patches = setup();
    const name = await screen.findByLabelText("Name");
    await waitFor(() => expect((name as HTMLInputElement).value).toBe("Company KB"));

    fireEvent.change(name, { target: { value: "Kestrel Ridge KB" } });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));

    await waitFor(() => expect(patches).toEqual([{ name: "Kestrel Ridge KB" }]));
  });

  it("warns before a profile change re-indexes every document", async () => {
    const patches = setup();
    fireEvent.click(await screen.findByRole("radio", { name: "Research papers" }));
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));

    const dialog = await screen.findByRole("dialog");
    expect(
      within(dialog).getByText(
        "Changing the document type re-indexes all 2 documents. They stay searchable on the current index until each finishes.",
      ),
    ).toBeDefined();
    expect(patches).toEqual([]);

    fireEvent.click(within(dialog).getByRole("button", { name: "Re-index and save" }));

    await waitFor(() => expect(patches).toEqual([{ profile: "research" }]));
  });

  it("changes nothing when the re-index is cancelled", async () => {
    const patches = setup();
    fireEvent.click(await screen.findByRole("radio", { name: "Research papers" }));
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));

    fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Cancel" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(patches).toEqual([]);
  });
});

describe("WorkspaceSettings errors", () => {
  it("shows a failed re-index save inside the dialog", async () => {
    mockApi({
      [`GET /v1/workspaces/${WS}`]: () => json(200, { id: WS, name: "Company KB", profile: "company", created_at: "2026-11-26T00:00:00Z" }),
      "GET /v1/profiles": () => json(200, PROFILES),
      [`GET /v1/workspaces/${WS}/documents`]: () => json(200, []),
      [`PATCH /v1/workspaces/${WS}`]: () =>
        json(500, { error: { code: "internal", message: "Settings could not be saved right now.", correlation_id: "c" } }),
    });
    renderWithQuery(<WorkspaceSettings workspaceId={WS} />);
    fireEvent.click(await screen.findByRole("radio", { name: "Research papers" }));
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    const dialog = await screen.findByRole("dialog");

    fireEvent.click(within(dialog).getByRole("button", { name: "Re-index and save" }));

    expect((await within(dialog).findByRole("alert")).textContent).toBe("Settings could not be saved right now.");
  });
});

describe("Deleting a workspace", () => {
  function server(email = "maya@example.com") {
    const api = mockApi({
      "GET /v1/auth/me": () => json(200, { id: "u", email, display_name: "Maya" }),
      [`GET /v1/workspaces/${WS}`]: () =>
        json(200, { id: WS, name: "Company KB", profile: "company", created_at: "2026-11-26T00:00:00Z" }),
      "GET /v1/profiles": () => json(200, PROFILES),
      [`GET /v1/workspaces/${WS}/documents`]: () => json(200, []),
      [`DELETE /v1/workspaces/${WS}`]: () => new Response(null, { status: 204 }),
    });
    renderWithQuery(<WorkspaceSettings workspaceId={WS} />);
    return api;
  }
  const deletes = (calls: Request[]) => calls.filter((r) => r.method === "DELETE");

  it("needs the exact name typed before it deletes", async () => {
    const { calls } = server();
    fireEvent.click(await screen.findByRole("button", { name: "Delete workspace" }));
    const dialog = await screen.findByRole("dialog", { name: "Delete workspace" });
    const confirm = within(dialog).getByRole("button", { name: "Delete permanently" });
    const input = within(dialog).getByLabelText("Type Company KB to confirm");
    expect(within(dialog).getByText(/This cannot be undone\./)).toBeDefined();

    fireEvent.change(input, { target: { value: "company kb" } });
    expect(confirm.hasAttribute("disabled")).toBe(true);
    fireEvent.change(input, { target: { value: "Company KB" } });
    fireEvent.click(confirm);

    await waitFor(() => expect(replace).toHaveBeenCalledWith("/workspaces"));
    expect(deletes(calls)).toHaveLength(1);
    // The router keeps this page alive: an open dialog would still be there on the way back.
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("offers no delete button on the shared demo", async () => {
    server("demo@provenance.local");

    expect(await screen.findByText("The shared demo workspaces cannot be deleted.")).toBeDefined();
    expect(screen.queryByRole("button", { name: "Delete workspace" })).toBeNull();
  });
});
