/** Errors from the API, normalised from its `{"error": {code, message, correlation_id}}` envelope. */

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly correlationId?: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

const OFFLINE_MESSAGE = "You're offline. Check your connection and try again.";
const GATEWAY_MESSAGE = "The server could not be reached. Try again.";

type Envelope = { error?: { code?: unknown; message?: unknown; correlation_id?: unknown } };

function envelope(body: unknown): Envelope["error"] | undefined {
  if (typeof body === "object" && body !== null && "error" in body) {
    const error = (body as Envelope).error;
    return typeof error === "object" && error !== null ? error : undefined;
  }
  return undefined;
}

export function toApiError(response: Response, body: unknown): ApiError {
  const error = envelope(body);
  if (error && typeof error.code === "string" && typeof error.message === "string") {
    const correlation = typeof error.correlation_id === "string" ? error.correlation_id : undefined;
    return new ApiError(response.status, error.code, error.message, correlation);
  }
  if (response.status >= 500) {
    return new ApiError(response.status, "bad_gateway", GATEWAY_MESSAGE);
  }
  return new ApiError(response.status, "unexpected", `The request failed (HTTP ${response.status}).`);
}

export function networkError(): ApiError {
  return new ApiError(0, "offline", OFFLINE_MESSAGE);
}

export function unwrap<T>(result: { data?: T; error?: unknown; response: Response }): T {
  if (result.response.ok && result.error === undefined) {
    return result.data as T;
  }
  throw toApiError(result.response, result.error);
}
