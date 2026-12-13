"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { api } from "./api/client";
import { unwrap } from "./api/errors";

const ME_KEY = ["me"] as const;
const HOME = "/workspaces";

/**
 * Only same-origin paths survive the round trip through sign-in (no open redirects). The value is
 * resolved the way the router will resolve it: URL parsing drops tabs and newlines, so "/\t/evil"
 * becomes "//evil" and leaves the site; comparing origins after parsing catches every such trick.
 * The result is checked too: "/.//evil" stays on this origin but resolves to the path "//evil",
 * which the router would read as another host.
 */
export function safeNext(next: string | null): string {
  if (!next || !next.startsWith("/")) return HOME;
  const base = typeof window === "undefined" ? "http://localhost" : window.location.origin;
  let target: URL;
  try {
    target = new URL(next, base);
  } catch {
    return HOME;
  }
  if (target.origin !== new URL(base).origin || target.pathname.startsWith("//")) return HOME;
  return `${target.pathname}${target.search}${target.hash}`;
}

const DEMO_EMAIL_DOMAIN = "@provenance.local";

/** The shared demo accounts (everyone using the live demo signs in as one). */
export function isDemoUser(email: string | undefined): boolean {
  return email?.endsWith(DEMO_EMAIL_DOMAIN) ?? false;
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

export function useRegister() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (body: { email: string; password: string; display_name: string }) =>
      unwrap(await api.POST("/v1/auth/register", { body })),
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

export function useDeleteAccount() {
  return useMutation({
    mutationFn: async (password: string) => {
      const result = await api.POST("/v1/auth/delete-account", { body: { password } });
      if (!result.response.ok) unwrap(result);
    },
  });
}
