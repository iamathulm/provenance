"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";

import { api } from "./api/client";
import { unwrap } from "./api/errors";
import type { components } from "./api/schema";

export type Analytics = components["schemas"]["AnalyticsOut"];

export function useAnalytics(workspaceId: string, days: number) {
  return useQuery({
    queryKey: ["analytics", workspaceId, days],
    queryFn: async () =>
      unwrap(
        await api.GET("/v1/workspaces/{workspace_id}/analytics", {
          params: { path: { workspace_id: workspaceId }, query: { days } },
        }),
      ),
    placeholderData: keepPreviousData,
  });
}
