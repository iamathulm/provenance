"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { api } from "./api/client";
import { unwrap } from "./api/errors";
import type { components } from "./api/schema";

export type Workspace = components["schemas"]["WorkspaceOut"];

export function useWorkspaces() {
  return useQuery({
    queryKey: ["workspaces"],
    queryFn: async () => unwrap(await api.GET("/v1/workspaces")),
  });
}

export function useWorkspace(id: string) {
  return useQuery({
    queryKey: ["workspaces", id],
    queryFn: async () =>
      unwrap(await api.GET("/v1/workspaces/{workspace_id}", { params: { path: { workspace_id: id } } })),
  });
}

export function useProfiles() {
  return useQuery({
    queryKey: ["profiles"],
    queryFn: async () => unwrap(await api.GET("/v1/profiles")),
    staleTime: Infinity,
  });
}

export function useCreateWorkspace() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (body: { name: string; profile: string }) =>
      unwrap(await api.POST("/v1/workspaces", { body })),
    onSuccess: () => client.invalidateQueries({ queryKey: ["workspaces"] }),
  });
}

export function useUpdateWorkspace(id: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (body: { name?: string; profile?: string }) =>
      unwrap(await api.PATCH("/v1/workspaces/{workspace_id}", { params: { path: { workspace_id: id } }, body })),
    // A profile change re-indexes every document: refresh their statuses too.
    onSuccess: () =>
      Promise.all([
        client.invalidateQueries({ queryKey: ["workspaces"] }),
        client.invalidateQueries({ queryKey: ["documents", id] }),
      ]),
  });
}

export function useDeleteWorkspace(id: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      const result = await api.DELETE("/v1/workspaces/{workspace_id}", {
        params: { path: { workspace_id: id } },
      });
      if (!result.response.ok) unwrap(result);
    },
    onSuccess: () => {
      for (const key of ["workspaces", "documents", "conversations"]) client.removeQueries({ queryKey: [key, id] });
      client.setQueryData<Workspace[]>(["workspaces"], (list) => list?.filter((w) => w.id !== id));
    },
  });
}
