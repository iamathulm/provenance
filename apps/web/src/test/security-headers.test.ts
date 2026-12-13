import { describe, expect, it } from "vitest";

import config from "../../next.config";

describe("security headers", () => {
  it("are sent with every response", async () => {
    const rules = (await config.headers?.()) ?? [];
    const everywhere = rules.find((rule) => rule.source === "/:path*");

    expect(Object.fromEntries(everywhere?.headers.map((h) => [h.key, h.value]) ?? [])).toEqual({
      // No other site may frame a page (clickjacking). Only framing is restricted: a fuller
      // policy would have to allow the inline theme script and styles.
      "Content-Security-Policy": "frame-ancestors 'none'",
      "X-Frame-Options": "DENY",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "strict-origin-when-cross-origin",
    });
  });
});
