import { request as httpRequest, type IncomingMessage } from "node:http";
import { request as httpsRequest } from "node:https";
import { Readable } from "node:stream";
import type { ReadableStream as NodeReadableStream } from "node:stream/web";

/**
 * Forwards a browser's `/api/*` request to the FastAPI service and streams the answer back.
 *
 * Next's own `/api` rewrite reuses connections to the API, and on Vercel a connection idle for five
 * seconds or more is dropped on the way without a reset: the next request waits about 12 seconds
 * for TCP retries before it moves to a new connection. This forwarder opens a connection per
 * request (`Connection: close`), so there is never an idle one to reuse. Uploads, which a Vercel
 * function cannot carry (4.5 MB request limit), stay on the rewrite: see `next.config.ts`.
 */

const UPSTREAM_IDLE_MS = 120_000; // answers stream for a while; silence for longer than this is a hang
const NO_BODY_STATUS = new Set([204, 205, 304]);
const HOP_BY_HOP = new Set([
  "connection",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
]);

const BAD_GATEWAY = {
  error: { code: "bad_gateway", message: "The server could not be reached. Try again." },
};

function badGateway(): Response {
  return Response.json(BAD_GATEWAY, { status: 502 });
}

function upstreamHeaders(request: Request, target: URL): Record<string, string> {
  const headers: Record<string, string> = {};
  request.headers.forEach((value, name) => {
    if (name !== "host" && !HOP_BY_HOP.has(name)) {
      headers[name] = value;
    }
  });
  headers.host = target.host;
  headers.connection = "close";
  return headers;
}

function responseHeaders(upstream: IncomingMessage): Headers {
  const headers = new Headers();
  // rawHeaders keeps every Set-Cookie as its own entry; the parsed form would fold them.
  for (let i = 0; i < upstream.rawHeaders.length; i += 2) {
    const name = upstream.rawHeaders[i];
    if (!HOP_BY_HOP.has(name.toLowerCase())) {
      headers.append(name, upstream.rawHeaders[i + 1]);
    }
  }
  return headers;
}

export function forwardToApi(request: Request, apiOrigin: string): Promise<Response> {
  const incoming = new URL(request.url);
  const target = new URL(apiOrigin);
  target.pathname = incoming.pathname.replace(/^\/api/, "") || "/";
  target.search = incoming.search;
  const send = target.protocol === "https:" ? httpsRequest : httpRequest;

  return new Promise<Response>((resolve) => {
    const upstream = send(
      target,
      { method: request.method, headers: upstreamHeaders(request, target) },
      (reply) => {
        const status = reply.statusCode ?? 502;
        const bodyless = request.method === "HEAD" || NO_BODY_STATUS.has(status);
        if (bodyless) {
          reply.resume();
        }
        resolve(
          new Response(bodyless ? null : (Readable.toWeb(reply) as ReadableStream), {
            status,
            statusText: reply.statusMessage,
            headers: responseHeaders(reply),
          }),
        );
      },
    );
    upstream.setTimeout(UPSTREAM_IDLE_MS, () => upstream.destroy(new Error("API timed out")));
    upstream.on("error", () => resolve(badGateway()));
    request.signal.addEventListener("abort", () => upstream.destroy(), { once: true });

    if (request.body === null) {
      upstream.end();
    } else {
      Readable.fromWeb(request.body as NodeReadableStream).pipe(upstream);
    }
  });
}
