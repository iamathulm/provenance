import { vi } from "vitest";

type Handler = (request: Request) => Response | Promise<Response>;

export function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

export function apiError(status: number, code: string, message: string): Response {
  return json(status, { error: { code, message, correlation_id: "test-correlation" } });
}

/** Route `METHOD /path` (path without the /api prefix) to a handler; anything else is a 404. */
export function mockApi(routes: Record<string, Handler>) {
  const calls: Request[] = [];
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = input instanceof Request ? input : new Request(new URL(String(input), "http://test"), init);
    calls.push(request);
    const path = new URL(request.url, "http://test").pathname.replace(/^\/api/, "");
    const handler = routes[`${request.method} ${path}`];
    return handler ? handler(request) : apiError(404, "not_found", `No mock for ${request.method} ${path}`);
  });
  vi.stubGlobal("fetch", fetchMock);
  return { calls, fetchMock };
}
