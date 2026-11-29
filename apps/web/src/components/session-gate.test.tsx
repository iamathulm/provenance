import { useQuery } from "@tanstack/react-query";
import { screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "@/lib/api/errors";
import { apiError, json, mockApi } from "@/test/api";
import { renderWithQuery } from "@/test/render";

import { SessionGate } from "./session-gate";

const replace = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace }),
  usePathname: () => "/w/1/chat",
}));

beforeEach(() => replace.mockReset());
afterEach(() => vi.unstubAllGlobals());

function Expiring() {
  useQuery({
    queryKey: ["expiring"],
    queryFn: async () => {
      throw new ApiError(401, "unauthenticated", "Sign in to continue.");
    },
  });
  return <p>Workspace content</p>;
}

describe("SessionGate", () => {
  it("shows the app to a signed-in user", async () => {
    mockApi({ "GET /v1/auth/me": () => json(200, { id: "u", email: "a@b.example", display_name: "A" }) });
    renderWithQuery(
      <SessionGate>
        <p>Workspace content</p>
      </SessionGate>,
    );

    expect(await screen.findByText("Workspace content")).toBeDefined();
  });

  it("sends a signed-out user to sign in and back here afterwards", async () => {
    mockApi({ "GET /v1/auth/me": () => apiError(401, "unauthenticated", "Sign in to continue.") });
    renderWithQuery(
      <SessionGate>
        <p>Workspace content</p>
      </SessionGate>,
    );

    await waitFor(() => expect(replace).toHaveBeenCalledWith("/sign-in?next=%2Fw%2F1%2Fchat"));
    expect(screen.queryByText("Workspace content")).toBeNull();
  });

  it("redirects when any other request finds the session expired", async () => {
    mockApi({ "GET /v1/auth/me": () => json(200, { id: "u", email: "a@b.example", display_name: "A" }) });
    renderWithQuery(
      <SessionGate>
        <Expiring />
      </SessionGate>,
    );

    await waitFor(() => expect(replace).toHaveBeenCalledWith("/sign-in?next=%2Fw%2F1%2Fchat"));
  });
});
