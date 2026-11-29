import { useMutation, useQuery } from "@tanstack/react-query";
import { fireEvent, screen, waitFor } from "@testing-library/react";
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

function ExpiringMutation() {
  const mutation = useMutation({
    mutationFn: async () => {
      throw new ApiError(401, "unauthenticated", "Sign in to continue.");
    },
  });
  return (
    <button type="button" onClick={() => mutation.mutate()}>
      Save
    </button>
  );
}

describe("SessionGate on expiry", () => {
  it("redirects when a mutation finds the session expired", async () => {
    mockApi({ "GET /v1/auth/me": () => json(200, { id: "u", email: "a@b.example", display_name: "A" }) });
    renderWithQuery(
      <SessionGate>
        <ExpiringMutation />
      </SessionGate>,
    );

    fireEvent.click(await screen.findByRole("button", { name: "Save" }));

    await waitFor(() => expect(replace).toHaveBeenCalledWith("/sign-in?next=%2Fw%2F1%2Fchat"));
  });

  it("drops the expired user's cached data before redirecting", async () => {
    mockApi({ "GET /v1/auth/me": () => apiError(401, "unauthenticated", "Sign in to continue.") });
    const { client } = renderWithQuery(
      <SessionGate>
        <p>Workspace content</p>
      </SessionGate>,
    );
    client.setQueryData(["workspaces"], [{ id: "ws-private" }]);

    await waitFor(() => expect(replace).toHaveBeenCalled());

    expect(client.getQueryData(["workspaces"])).toBeUndefined();
  });

  it("explains a failed session check instead of loading forever", async () => {
    let calls = 0;
    mockApi({
      "GET /v1/auth/me": () => {
        calls += 1;
        return calls === 1
          ? apiError(503, "unavailable", "Service unavailable.")
          : json(200, { id: "u", email: "a@b.example", display_name: "A" });
      },
    });
    renderWithQuery(
      <SessionGate>
        <p>Workspace content</p>
      </SessionGate>,
    );

    expect((await screen.findByRole("alert")).textContent).toContain("could not be checked");
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));

    expect(await screen.findByText("Workspace content")).toBeDefined();
    expect(replace).not.toHaveBeenCalled();
  });
});
