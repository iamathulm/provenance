import { fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { safeNext } from "@/lib/session";
import { apiError, json, mockApi } from "@/test/api";
import { renderWithQuery } from "@/test/render";

import { SignInForm } from "./sign-in-form";

const replace = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace, push: vi.fn() }),
}));

const USER = { id: "u-1", email: "demo@provenance.local", display_name: "Demo" };

beforeEach(() => replace.mockReset());
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

function fill(email: string, password: string) {
  fireEvent.change(screen.getByLabelText("Email"), { target: { value: email } });
  fireEvent.change(screen.getByLabelText("Password"), { target: { value: password } });
}

describe("SignInForm", () => {
  it("signs in and goes to the requested page", async () => {
    mockApi({ "POST /v1/auth/login": () => json(200, USER) });
    renderWithQuery(<SignInForm next="/w/1/chat" />);

    fill("demo@provenance.local", "secret-password");
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));

    await waitFor(() => expect(replace).toHaveBeenCalledWith("/w/1/chat"));
  });

  it("shows one non-enumerating error and keeps what was typed", async () => {
    mockApi({
      "POST /v1/auth/login": () => apiError(401, "invalid_credentials", "Invalid email or password."),
    });
    renderWithQuery(<SignInForm next={null} />);

    fill("someone@example.com", "wrong-password");
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));

    expect((await screen.findByRole("alert")).textContent).toBe("Email or password is incorrect.");
    expect((screen.getByLabelText("Email") as HTMLInputElement).value).toBe("someone@example.com");
    expect(replace).not.toHaveBeenCalled();
  });

  it("makes the demo button the one primary action in demo mode", () => {
    vi.stubEnv("NEXT_PUBLIC_DEMO_MODE", "true");
    mockApi({});
    renderWithQuery(<SignInForm next={null} />);

    const demo = screen.getByRole("button", { name: "Continue as demo user" });
    const signIn = screen.getByRole("button", { name: "Sign in" });

    expect(demo.getAttribute("data-variant")).toBe("primary");
    expect(signIn.getAttribute("data-variant")).not.toBe("primary");
  });

  it("keeps Sign in as the primary action outside demo mode", () => {
    mockApi({});
    renderWithQuery(<SignInForm next={null} />);

    expect(screen.getByRole("button", { name: "Sign in" }).getAttribute("data-variant")).toBe("primary");
  });

  it("offers demo access only in demo mode", async () => {
    vi.stubEnv("NEXT_PUBLIC_DEMO_MODE", "true");
    mockApi({ "POST /v1/auth/demo-login": () => json(200, USER) });
    renderWithQuery(<SignInForm next={null} />);

    fireEvent.click(screen.getByRole("button", { name: "Continue as demo user" }));

    await waitFor(() => expect(replace).toHaveBeenCalledWith("/workspaces"));
  });

  it("hides demo access outside demo mode", () => {
    vi.stubEnv("NEXT_PUBLIC_DEMO_MODE", "false");
    renderWithQuery(<SignInForm next={null} />);

    expect(screen.queryByRole("button", { name: "Continue as demo user" })).toBeNull();
  });
});

describe("safeNext", () => {
  it.each([
    [null, "/workspaces"],
    ["/w/1/chat", "/w/1/chat"],
    ["//evil.example", "/workspaces"],
    ["https://evil.example", "/workspaces"],
    ["/\\evil.example", "/workspaces"],
    // URL parsing strips tabs and newlines, so these would resolve to https://evil.example/.
    ["/\t/evil.example", "/workspaces"],
    ["/\n/evil.example", "/workspaces"],
    ["/\r/evil.example", "/workspaces"],
    ["/w/1/chat?x=1#top", "/w/1/chat?x=1#top"],
  ])("maps %s to %s", (next, expected) => {
    expect(safeNext(next)).toBe(expected);
  });
});
