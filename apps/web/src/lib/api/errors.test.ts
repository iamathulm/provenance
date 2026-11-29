import { describe, expect, it } from "vitest";

import { ApiError, toApiError, unwrap } from "./errors";

function response(status: number): Response {
  return new Response(null, { status });
}

describe("toApiError", () => {
  it("reads the API's error envelope", () => {
    const body = {
      error: { code: "unauthorized", message: "Sign in to continue.", correlation_id: "c-1" },
    };

    const error = toApiError(response(401), body);

    expect(error).toBeInstanceOf(ApiError);
    expect(error.status).toBe(401);
    expect(error.code).toBe("unauthorized");
    expect(error.message).toBe("Sign in to continue.");
    expect(error.correlationId).toBe("c-1");
  });

  it("gives a plain message when a proxy answers with HTML", () => {
    const error = toApiError(response(502), "<html>Bad gateway</html>");

    expect(error.code).toBe("bad_gateway");
    expect(error.message).toBe("The server could not be reached. Try again.");
  });
});

describe("unwrap", () => {
  it("returns data on success", () => {
    expect(unwrap({ data: { ok: true }, response: response(200) })).toEqual({ ok: true });
  });

  it("throws the API error on failure", () => {
    const body = { error: { code: "not_found", message: "Not found.", correlation_id: "c-2" } };

    expect(() => unwrap({ error: body, response: response(404) })).toThrow("Not found.");
  });
});
