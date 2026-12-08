import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { apiError, json, mockApi } from "@/test/api";
import { renderWithQuery } from "@/test/render";

import { AccountSettings } from "./account-settings";

const replace = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace, push: vi.fn() }) }));

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
  document.documentElement.removeAttribute("data-theme");
});

describe("AccountSettings", () => {
  it("shows the account and switches the theme", async () => {
    mockApi({ "GET /v1/auth/me": () => json(200, { id: "u", email: "demo@provenance.local", display_name: "Demo" }) });
    renderWithQuery(<AccountSettings />);

    expect(await screen.findByText("demo@provenance.local")).toBeDefined();
    fireEvent.click(screen.getByRole("radio", { name: "Dark" }));

    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(screen.getByRole("button", { name: "Sign out" })).toBeDefined();
  });
});

describe("Deleting the account", () => {
  function server(answer: () => Response, email = "maya@example.com") {
    const leave = vi.fn();
    vi.stubGlobal("location", { origin: window.location.origin, replace: leave });
    const bodies: unknown[] = [];
    mockApi({
      "GET /v1/auth/me": () => json(200, { id: "u", email, display_name: "Maya" }),
      "POST /v1/auth/delete-account": async (request) => {
        bodies.push(await request.json());
        return answer();
      },
    });
    renderWithQuery(<AccountSettings />);
    return { leave, bodies };
  }

  async function confirmWith(password: string) {
    fireEvent.click(await screen.findByRole("button", { name: "Delete account" }));
    const dialog = await screen.findByRole("dialog", { name: "Delete account" });
    expect(within(dialog).getByText(/This cannot be undone\./)).toBeDefined();
    fireEvent.change(within(dialog).getByLabelText("Password"), { target: { value: password } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Delete permanently" }));
    return dialog;
  }

  it("sends the password and leaves for the home page", async () => {
    const { leave, bodies } = server(() => new Response(null, { status: 204 }));

    await confirmWith("correct horse battery");

    await waitFor(() => expect(leave).toHaveBeenCalledWith("/"));
    expect(bodies).toEqual([{ password: "correct horse battery" }]);
  });

  it("says so when the password is wrong and stays put", async () => {
    const { leave } = server(() => apiError(403, "forbidden", "That password is not correct."));

    const dialog = await confirmWith("wrong password");

    expect(await within(dialog).findByRole("alert")).toHaveProperty("textContent", "That password is not correct.");
    expect(leave).not.toHaveBeenCalled();
  });

  it("offers no delete button to the shared demo", async () => {
    server(() => new Response(null, { status: 204 }), "demo@provenance.local");

    expect(await screen.findByText("The shared demo account cannot be deleted.")).toBeDefined();
    expect(screen.queryByRole("button", { name: "Delete account" })).toBeNull();
  });
});
