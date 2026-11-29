import { fireEvent, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { json, mockApi } from "@/test/api";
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
