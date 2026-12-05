import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act } from "@testing-library/react";
import type { ReactNode } from "react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { SiteNav } from "./site-nav";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  usePathname: () => "/workspaces",
}));
vi.mock("next/link", () => ({
  default: ({ href, children, ...props }: { href: string; children: ReactNode }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

const clientWith = (me?: unknown) => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  if (me) client.setQueryData(["me"], me);
  return client;
};
const page = (client: QueryClient) => (
  <QueryClientProvider client={client}>
    <SiteNav />
  </QueryClientProvider>
);

describe("SiteNav hydration", () => {
  it("matches the server HTML even when the session has already loaded by the time the bar hydrates", async () => {
    // The server knows nobody; a deferred Suspense boundary can hydrate after the session query resolved.
    const html = renderToString(page(clientWith()));
    const container = document.createElement("div");
    container.innerHTML = html;
    document.body.append(container);
    const mismatches: unknown[] = [];

    await act(async () => {
      hydrateRoot(container, page(clientWith({ id: "u1", email: "maya@example.com", display_name: "Maya" })), {
        onRecoverableError: (error) => mismatches.push(error),
      });
    });

    expect(mismatches).toEqual([]);
    container.remove();
  });
});
