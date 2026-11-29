"use client";

import { useMutation } from "@tanstack/react-query";

import { api } from "./api/client";
import { unwrap } from "./api/errors";
import type { components } from "./api/schema";

export type SearchMode = components["schemas"]["SearchIn"]["mode"];
export type SearchResult = components["schemas"]["SearchOut"];
export type Hit = components["schemas"]["HitOut"];

export const MODES: { value: NonNullable<SearchMode>; label: string }[] = [
  { value: "hybrid_rerank", label: "Hybrid + rerank" },
  { value: "hybrid", label: "Hybrid" },
  { value: "dense", label: "Vector" },
  { value: "sparse", label: "Keyword" },
];

export function useSearch(workspaceId: string) {
  return useMutation({
    mutationFn: async (body: { query: string; mode: NonNullable<SearchMode>; document_ids: string[] }) =>
      unwrap(
        await api.POST("/v1/workspaces/{workspace_id}/search", {
          params: { path: { workspace_id: workspaceId } },
          body: { ...body, top_k: 10 },
        }),
      ),
  });
}
