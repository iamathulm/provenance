"use client";

import { useQueryClient } from "@tanstack/react-query";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, type ReactNode } from "react";

import { Skeleton } from "@/components/ui/skeleton";
import { ApiError } from "@/lib/api/errors";
import { useMe } from "@/lib/session";

function expired(error: unknown): boolean {
  return error instanceof ApiError && error.status === 401;
}

/** Renders the app for a signed-in user; any 401, from any request, returns them to sign-in. */
export function SessionGate({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const client = useQueryClient();
  const me = useMe();
  const target = `/sign-in?next=${encodeURIComponent(pathname)}`;

  useEffect(() => {
    if (expired(me.error)) router.replace(target);
  }, [me.error, router, target]);

  useEffect(
    () =>
      client.getQueryCache().subscribe((event) => {
        if (event.type === "updated" && expired(event.query.state.error)) router.replace(target);
      }),
    [client, router, target],
  );

  if (me.data) return children;
  return (
    <div className="flex flex-1 flex-col gap-lg p-xl" aria-busy="true">
      <span className="sr-only">Loading your workspace…</span>
      <Skeleton className="h-[60px] w-full" />
      <Skeleton className="h-64 w-full max-w-[760px]" />
    </div>
  );
}
