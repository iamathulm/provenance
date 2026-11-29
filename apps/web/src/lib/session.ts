"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { api } from "./api/client";
import { unwrap } from "./api/errors";

const ME_KEY = ["me"] as const;
const HOME = "/workspaces";

/** Only same-origin paths survive the round trip through sign-in (no open redirects). */
export function safeNext(next: string | null): string {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) {
    return HOME;
  }
  return next;
}

export function useMe() {
  return useQuery({
    queryKey: ME_KEY,
    queryFn: async () => unwrap(await api.GET("/v1/auth/me")),
    retry: false,
  });
}

export function useSignIn() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (body: { email: string; password: string }) =>
      unwrap(await api.POST("/v1/auth/login", { body })),
    onSuccess: (user) => client.setQueryData(ME_KEY, user),
  });
}

export function useDemoSignIn() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async () =>
      unwrap(await api.POST("/v1/auth/demo-login", { body: { account: "primary" } })),
    onSuccess: (user) => client.setQueryData(ME_KEY, user),
  });
}

export function useSignOut() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      const result = await api.POST("/v1/auth/logout");
      if (!result.response.ok) unwrap(result);
    },
    onSettled: () => client.clear(),
  });
}
