// @vitest-environment node
import { createServer, type IncomingHttpHeaders, type Server } from "node:http";
import type { AddressInfo } from "node:net";

import { afterEach, describe, expect, it } from "vitest";

import { forwardToApi } from "./proxy";

type Seen = { method?: string; url?: string; headers: IncomingHttpHeaders; body: string };

let server: Server | undefined;

afterEach(async () => {
  const closing = server;
  server = undefined;
  if (closing) {
    closing.closeAllConnections();
    await new Promise((done) => closing.close(done));
  }
});

async function upstream(
  handle: (seen: Seen, respond: import("node:http").ServerResponse) => void,
): Promise<{ origin: string; seen: Seen }> {
  const seen: Seen = { headers: {}, body: "" };
  server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", () => {
      seen.method = req.method;
      seen.url = req.url;
      seen.headers = req.headers;
      seen.body = Buffer.concat(chunks).toString();
      handle(seen, res);
    });
  });
  await new Promise<void>((ready) => server!.listen(0, "127.0.0.1", ready));
  return { origin: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, seen };
}

describe("forwardToApi", () => {
  it("sends the method, path without /api, query, body and caller headers", async () => {
    const { origin, seen } = await upstream((_, res) => res.end("ok"));
    const request = new Request("https://site.test/api/v1/workspaces/w1/search?x=1", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        cookie: "session=abc",
        origin: "https://site.test",
        "x-forwarded-for": "203.0.113.9",
      },
      body: JSON.stringify({ query: "leave" }),
    });

    const response = await forwardToApi(request, origin);

    expect(response.status).toBe(200);
    expect(seen.method).toBe("POST");
    expect(seen.url).toBe("/v1/workspaces/w1/search?x=1");
    expect(seen.body).toBe('{"query":"leave"}');
    expect(seen.headers.cookie).toBe("session=abc");
    expect(seen.headers.origin).toBe("https://site.test");
    expect(seen.headers["x-forwarded-for"]).toBe("203.0.113.9");
  });

  it("addresses the API by its own host and asks it to close the connection", async () => {
    // A connection kept idle can be dropped silently on the way (the live site stalled 12 s on
    // one), so every request opens its own.
    const { origin, seen } = await upstream((_, res) => res.end("ok"));
    const request = new Request("https://site.test/api/healthz", {
      headers: { host: "site.test", connection: "keep-alive", "keep-alive": "timeout=5" },
    });

    await forwardToApi(request, origin);

    expect(seen.headers.host).toBe(new URL(origin).host);
    expect(seen.headers.connection).toBe("close");
    expect(seen.headers["keep-alive"]).toBeUndefined();
  });

  it("relays the status, headers and every Set-Cookie separately", async () => {
    const { origin } = await upstream((_, res) => {
      res.writeHead(201, {
        "content-type": "application/json",
        "set-cookie": ["a=1; Path=/; HttpOnly", "b=2; Path=/"],
        "x-correlation-id": "c-1",
      });
      res.end('{"id":"7"}');
    });

    const response = await forwardToApi(new Request("https://site.test/api/v1/x"), origin);

    expect(response.status).toBe(201);
    expect(response.headers.get("x-correlation-id")).toBe("c-1");
    expect(response.headers.getSetCookie()).toEqual(["a=1; Path=/; HttpOnly", "b=2; Path=/"]);
    expect(await response.json()).toEqual({ id: "7" });
  });

  it("streams the answer as it arrives instead of buffering it", async () => {
    let finish: () => void = () => {};
    const { origin } = await upstream((_, res) => {
      res.writeHead(200, { "content-type": "text/event-stream" });
      res.write("event: token\ndata: {}\n\n");
      finish = () => res.end("event: done\ndata: {}\n\n");
    });

    const response = await forwardToApi(new Request("https://site.test/api/v1/stream"), origin);
    const reader = response.body!.getReader();
    const first = await reader.read();

    expect(new TextDecoder().decode(first.value)).toContain("event: token");
    finish();
    const rest = await reader.read();
    expect(new TextDecoder().decode(rest.value)).toContain("event: done");
  });

  it("returns no body for 204", async () => {
    const { origin } = await upstream((_, res) => {
      res.writeHead(204);
      res.end();
    });

    const response = await forwardToApi(
      new Request("https://site.test/api/v1/x", { method: "DELETE" }),
      origin,
    );

    expect(response.status).toBe(204);
    expect(response.body).toBeNull();
  });

  it("answers 502 in the API's error envelope when the API cannot be reached", async () => {
    const response = await forwardToApi(new Request("https://site.test/api/healthz"), "http://127.0.0.1:1");

    expect(response.status).toBe(502);
    const body = (await response.json()) as { error: { code: string; message: string } };
    expect(body.error.code).toBe("bad_gateway");
    expect(body.error.message).toMatch(/could not be reached/);
  });
});
