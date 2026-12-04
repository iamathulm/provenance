import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { apiError, json, mockApi } from "@/test/api";
import { renderWithQuery } from "@/test/render";

import { SiteNav } from "./site-nav";

const replace = vi.fn();
let pathname = "/";
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace, push: vi.fn() }),
  usePathname: () => pathname,
}));
vi.mock("next/link", () => ({
  default: ({ href, children, ...props }: { href: string; children: ReactNode }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

const DEMO = { id: "u1", email: "demo@provenance.local", display_name: "Demo" };
const SIGNED_OUT = () => apiError(401, "unauthenticated", "Sign in to continue.");

beforeEach(() => {
  replace.mockReset();
  pathname = "/";
});
afterEach(() => vi.unstubAllGlobals());

// The bar's buttons live inside the collapsed panel, which is aria-hidden until opened.
const cta = (name: string) => screen.findByRole("button", { name, hidden: true });
// The call to action, not the same-named link inside a menu card (those sit in list items).
const demoCta = () =>
  screen.queryAllByRole("link", { name: "Try the demo", hidden: true }).filter((link) => !link.closest("li"));

describe("SiteNav", () => {
  it("links the wordmark to the landing page and invites a signed-out visitor to try the demo", async () => {
    mockApi({ "GET /v1/auth/me": SIGNED_OUT });
    renderWithQuery(<SiteNav />);

    expect(screen.getByRole("link", { name: "Provenance home" }).getAttribute("href")).toBe("/");
    await waitFor(() => expect(demoCta()).toHaveLength(1));
    expect(demoCta()[0].getAttribute("href")).toBe("/sign-in");
  });

  it("shows Sign out instead when signed in, and signing out returns to the sign-in page", async () => {
    const { calls } = mockApi({
      "GET /v1/auth/me": () => json(200, DEMO),
      "GET /v1/operator/overview": () => json(200, {}),
      "POST /v1/auth/logout": () => new Response(null, { status: 204 }),
    });
    pathname = "/workspaces";
    renderWithQuery(<SiteNav />);

    fireEvent.click(await cta("Sign out"));

    await waitFor(() => expect(replace).toHaveBeenCalledWith("/sign-in"));
    expect(calls.some((c) => c.method === "POST" && c.url.endsWith("/v1/auth/logout"))).toBe(true);
    expect(demoCta()).toHaveLength(0);
  });

  it("offers Open workspaces, not Sign out, to a signed-in visitor on the landing page", async () => {
    mockApi({
      "GET /v1/auth/me": () => json(200, DEMO),
      "GET /v1/operator/overview": () => json(200, {}),
    });
    pathname = "/";
    renderWithQuery(<SiteNav />);

    const open = await screen.findByRole("link", { name: "Open workspaces", hidden: true });

    expect(open.getAttribute("href")).toBe("/workspaces");
    expect(screen.queryByRole("button", { name: "Sign out", hidden: true })).toBeNull();
    expect(demoCta()).toHaveLength(0);
  });

  it("does not offer Try the demo on the sign-in page itself", async () => {
    mockApi({ "GET /v1/auth/me": SIGNED_OUT });
    pathname = "/sign-in";
    renderWithQuery(<SiteNav />);

    await waitFor(() => expect(screen.getByRole("navigation", { name: "Site" })).toBeDefined());
    expect(demoCta()).toHaveLength(0);
  });

  it("shows no call to action inside the app until the session is known, so it never flashes", () => {
    mockApi({ "GET /v1/auth/me": () => new Promise<Response>(() => {}) });
    pathname = "/workspaces";
    renderWithQuery(<SiteNav />);

    expect(demoCta()).toHaveLength(0);
    expect(screen.queryByRole("button", { name: "Sign out", hidden: true })).toBeNull();
  });

  it("opens as cards with the signed-in user's links and closes with Escape", async () => {
    mockApi({
      "GET /v1/auth/me": () => json(200, DEMO),
      "GET /v1/operator/overview": () => json(200, {}),
    });
    pathname = "/workspaces";
    renderWithQuery(<SiteNav />);
    await cta("Sign out");
    const toggle = screen.getByRole("button", { expanded: false });

    fireEvent.click(toggle);

    await waitFor(() => expect(toggle.getAttribute("aria-expanded")).toBe("true"));
    const menu = screen.getByRole("navigation", { name: "Site" });
    expect(within(menu).getByRole("link", { name: "Workspaces" }).getAttribute("href")).toBe("/workspaces");
    expect(within(menu).getByRole("link", { name: "Account" }).getAttribute("href")).toBe("/account");
    expect(await within(menu).findByRole("link", { name: "Under the hood" })).toBeDefined();
    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => expect(toggle.getAttribute("aria-expanded")).toBe("false"));
  });
  it("lets a long email wrap inside its menu card instead of running into the next card", async () => {
    const email = "firstname.lastname@university-example.edu";
    mockApi({
      "GET /v1/auth/me": () => json(200, { id: "u2", email, display_name: "Long" }),
      "GET /v1/operator/overview": () => apiError(403, "forbidden", "No."),
    });
    pathname = "/workspaces";
    renderWithQuery(<SiteNav />);
    await cta("Sign out");

    expect(screen.getByText(email).className).toContain("[overflow-wrap:anywhere]");
  });

  it("does not ask the operator endpoint anything of a signed-out visitor", async () => {
    const { calls } = mockApi({ "GET /v1/auth/me": SIGNED_OUT });
    renderWithQuery(<SiteNav />);
    await waitFor(() => expect(demoCta()).toHaveLength(1));

    expect(calls.some((c) => c.url.endsWith("/v1/operator/overview"))).toBe(false);
  });

  it("offers Under the hood to an operator who signs in after the bar first loaded", async () => {
    let signedIn = false;
    mockApi({
      "GET /v1/auth/me": SIGNED_OUT,
      "GET /v1/operator/overview": () => (signedIn ? json(200, {}) : SIGNED_OUT()),
    });
    const { client } = renderWithQuery(<SiteNav />);
    await waitFor(() => expect(demoCta()).toHaveLength(1));

    signedIn = true;
    act(() => client.setQueryData(["me"], DEMO)); // what signing in does

    expect(await screen.findByRole("link", { name: "Under the hood", hidden: true })).toBeDefined();
  });
});
