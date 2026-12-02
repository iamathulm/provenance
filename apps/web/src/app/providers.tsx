"use client";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";

import { SparkLayer } from "@/components/motion/spark";
import { ServerWake } from "@/components/server-wake";
import { ApiError } from "@/lib/api/errors";

function shouldRetry(failures: number, error: unknown): boolean {
  // Client errors are answers, not glitches; only unreachable-server errors are worth retrying.
  if (error instanceof ApiError && error.code !== "offline" && error.status < 500) return false;
  return failures < 2;
}

function makeQueryClient(): QueryClient {
  return new QueryClient({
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
