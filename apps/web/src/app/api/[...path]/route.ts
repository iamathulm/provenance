import { forwardToApi } from "@/lib/proxy";

// Answers stream for a while (Groq queues requests); the default function limit would cut them.
export const maxDuration = 60;

// Read when the server runs: Vercel and the Docker image both set it.
const API_ORIGIN = process.env.API_ORIGIN ?? "http://127.0.0.1:8000";

function forward(request: Request): Promise<Response> {
  return forwardToApi(request, API_ORIGIN);
}

export {
  forward as DELETE,
  forward as GET,
  forward as HEAD,
  forward as OPTIONS,
  forward as PATCH,
  forward as POST,
  forward as PUT,
};
