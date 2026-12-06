import type { NextConfig } from "next";

// The browser only ever talks to this origin: `/api/*` is proxied to the FastAPI service, so the
// session cookie stays first-party and the API needs no CORS.
const API_ORIGIN = process.env.API_ORIGIN ?? "http://127.0.0.1:8000";

const nextConfig: NextConfig = {
  // A self-contained server (`.next/standalone/server.js`) for the Docker image. Rewrites, and so
  // API_ORIGIN, are resolved at build time: the image is built with API_ORIGIN=http://api:8000.
  output: "standalone",
  cacheComponents: true,
  partialPrefetching: true,
  experimental: {
    // The /api rewrite buffers request bodies up to this size: above the API's 10 MB file limit
    // plus multipart overhead, so a valid upload is never truncated on the way through.
    proxyClientMaxBodySize: "11mb",
    // Milliseconds. Answers stream for a while (table answers about 12 s locally, longer while
    // Groq queues requests), so the proxy must not cut a stream at its 30 s default.
    proxyTimeout: 120_000,
  },
  async rewrites() {
    return [{ source: "/api/:path*", destination: `${API_ORIGIN}/:path*` }];
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
