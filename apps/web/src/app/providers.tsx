"use client";

import { MutationCache, QueryCache, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";

import { SparkLayer } from "@/components/motion/spark";
import { ServerWake, wakeOnGatewayError } from "@/components/server-wake";
import { ApiError } from "@/lib/api/errors";

function shouldRetry(failures: number, error: unknown): boolean {
  // Client errors are answers, not glitches; only unreachable-server errors are worth retrying.
  if (error instanceof ApiError && error.code !== "offline" && error.status < 500) return false;
  return failures < 2;
}

function makeQueryClient(): QueryClient {
  return new QueryClient({
    // A request that hits a sleeping cloud API brings the "Starting the demo server" banner back.
    queryCache: new QueryCache({ onError: wakeOnGatewayError }),
    mutationCache: new MutationCache({ onError: wakeOnGatewayError }),
    defaultOptions: {
      queries: { retry: shouldRetry, refetchOnWindowFocus: false, staleTime: 5_000 },
      mutations: { retry: false },
    },
  });
}

export function Providers({ children }: { children: ReactNode }) {
  const [client] = useState(makeQueryClient);
  return (
    <QueryClientProvider client={client}>
      <SparkLayer>{children}</SparkLayer>
      <ServerWake />
    </QueryClientProvider>
  );
}
