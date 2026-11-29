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

export const api = createClient<paths>({ baseUrl: API_BASE, credentials: "same-origin" });
api.use(reachability);
