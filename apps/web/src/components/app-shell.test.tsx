import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { json, mockApi } from "@/test/api";
import { renderWithQuery } from "@/test/render";

import { AppShell } from "./app-shell";

const replace = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace, push: vi.fn() }),
  usePathname: () => "/w/ws-1/documents",
}));
vi.mock("next/link", () => ({
  default: ({ href, children, ...props }: { href: string; children: ReactNode }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

afterEach(() => vi.unstubAllGlobals());

const WORKSPACE = { id: "ws-1", name: "Company KB", profile: "company", created_at: "2026-11-26T00:00:00Z", document_count: 21 };

function renderShell(operator = false) {
  const api = mockApi({
    "GET /v1/operator/overview": () =>
      operator ? json(200, {}) : json(403, { error: { code: "forbidden", message: "No.", correlation_id: "c" } }),
    "GET /v1/auth/me": () => json(200, { id: "u", email: "demo@provenance.local", display_name: "Demo" }),
    "POST /v1/auth/logout": () => new Response(null, { status: 204 }),
  });
  return { ...api, ...renderWithQuery(
    <AppShell workspace={WORKSPACE}>
      <p>Screen</p>
    </AppShell>,
  ) };
}

describe("AppShell", () => {
  it("marks the current section in the workspace navigation", async () => {
    renderShell();
    const nav = screen.getByRole("navigation", { name: "Workspace" });

    const current = nav.querySelector('[aria-current="page"]');

    expect(current?.textContent).toBe("Documents");
    expect(nav.querySelector('a[href="/w/ws-1/chat"]')?.textContent).toBe("Chat");
    expect(nav.querySelector('a[href="/w/ws-1/search"]')?.textContent).toBe("Search Explorer");
    expect(nav.querySelector('a[href="/w/ws-1/analytics"]')?.textContent).toBe("Analytics");
    expect(nav.querySelector('a[href="/w/ws-1/settings"]')?.textContent).toBe("Settings");
    expect(within(screen.getByRole("complementary")).getByText("Company KB")).toBeDefined();
  });

  it("leaves the wordmark, account and sign-out to the site bar", () => {
    renderShell();

    expect(screen.queryByRole("link", { name: "Provenance" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Account" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Sign out" })).toBeNull();
  });

  it("opens the navigation from a menu button on small screens", () => {
    renderShell();
    const menu = screen.getByRole("button", { name: "Open navigation" });

    expect(menu.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(menu);

    expect(menu.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByRole("dialog", { name: "Navigation" })).toBeDefined();
  });

  it("links the operator view only for operators", async () => {
    renderShell(true);

    expect((await screen.findByRole("link", { name: "Under the hood" })).getAttribute("href")).toBe("/operator");
  });

  it("hides the operator view from everyone else", async () => {
    const { calls } = renderShell(false);
    await waitFor(() =>
      expect(calls.some((c) => c.url.endsWith("/v1/operator/overview"))).toBe(true),
    );

    expect(screen.queryByRole("link", { name: "Under the hood" })).toBeNull();
  });

  it("puts the page content in the main landmark", () => {
    renderShell();

    expect(screen.getByRole("main").textContent).toBe("Screen");
  });
});
