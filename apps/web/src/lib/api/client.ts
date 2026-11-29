import createClient, { type Middleware } from "openapi-fetch";

import { reportRequest } from "../online";
import { networkError } from "./errors";
import type { paths } from "./schema";

/** Same-origin requests through the Next.js `/api` rewrite, so the session cookie stays first-party. */
export const API_BASE = "/api";

const reachability: Middleware = {
  onResponse() {
    reportRequest(null);
  },
  onError() {
    const error = networkError();
    reportRequest(error);
    return error;
  },
};

// Look fetch up per call (not once at import) so tests and polyfills can replace it.
export const api = createClient<paths>({
  // Absolute, because Request needs one outside the browser (tests); same origin either way.
  baseUrl: typeof window === "undefined" ? API_BASE : `${window.location.origin}${API_BASE}`,
  credentials: "same-origin",
  fetch: (request) => globalThis.fetch(request),
});
api.use(reachability);
