"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import type { VersionStatus } from "@/components/ui/status-badge";

import { api, API_BASE } from "./api/client";
import { unwrap } from "./api/errors";
import type { components } from "./api/schema";

export type Document = components["schemas"]["DocumentOut"];

const POLL_MS = 2_000;
const IN_FLIGHT = new Set(["queued", "processing"]);

export function statusOf(document: Document): VersionStatus {
  return document.latest_version.status as VersionStatus;
}

function documentsKey(workspaceId: string) {
  return ["documents", workspaceId] as const;
}

export function useDocuments(workspaceId: string) {
  return useQuery({
    queryKey: documentsKey(workspaceId),
    queryFn: async () =>
      unwrap(
        await api.GET("/v1/workspaces/{workspace_id}/documents", {
          params: { path: { workspace_id: workspaceId } },
        }),
      ),
    // Poll only while something is being indexed; a settled library costs nothing.
    refetchInterval: (query) =>
      query.state.data?.some((d) => IN_FLIGHT.has(d.latest_version.status)) ? POLL_MS : false,
  });
}

export function useDocument(workspaceId: string, documentId: string) {
  return useQuery({
    queryKey: [...documentsKey(workspaceId), documentId],
    queryFn: async () =>
      unwrap(
        await api.GET("/v1/workspaces/{workspace_id}/documents/{document_id}", {
          params: { path: { workspace_id: workspaceId, document_id: documentId } },
        }),
      ),
    refetchInterval: (query) =>
      query.state.data && IN_FLIGHT.has(query.state.data.latest_version.status) ? POLL_MS : false,
  });
}

export function useChunks(workspaceId: string, documentId: string, enabled: boolean) {
  return useQuery({
    queryKey: [...documentsKey(workspaceId), documentId, "chunks"],
    enabled,
    queryFn: async () =>
      unwrap(
        await api.GET("/v1/workspaces/{workspace_id}/documents/{document_id}/chunks", {
          params: {
            path: { workspace_id: workspaceId, document_id: documentId },
            query: { limit: 50 },
          },
        }),
      ),
  });
}

export function useRetryDocument(workspaceId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (documentId: string) =>
      unwrap(
        await api.POST("/v1/workspaces/{workspace_id}/documents/{document_id}/retry", {
          params: { path: { workspace_id: workspaceId, document_id: documentId } },
        }),
      ),
    onSettled: () => client.invalidateQueries({ queryKey: documentsKey(workspaceId) }),
  });
}

export function useDeleteDocument(workspaceId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (documentId: string) => {
      const result = await api.DELETE("/v1/workspaces/{workspace_id}/documents/{document_id}", {
        params: { path: { workspace_id: workspaceId, document_id: documentId } },
      });
      if (!result.response.ok) unwrap(result);
    },
    onSettled: () => client.invalidateQueries({ queryKey: documentsKey(workspaceId) }),
  });
}

export function useInvalidateDocuments(workspaceId: string) {
  const client = useQueryClient();
  return () => client.invalidateQueries({ queryKey: documentsKey(workspaceId) });
}

/** Opens the original file through a short-lived signed link (same-origin via the /api proxy). */
export async function openOriginal(workspaceId: string, fileId: string): Promise<void> {
  const link = unwrap(
    await api.POST("/v1/workspaces/{workspace_id}/files/{file_id}/link", {
      params: { path: { workspace_id: workspaceId, file_id: fileId } },
    }),
  );
  window.open(`${API_BASE}${link.url}`, "_blank", "noopener");
}
