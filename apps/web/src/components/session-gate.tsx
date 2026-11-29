"use client";

import { useQueryClient } from "@tanstack/react-query";
import { usePathname, useRouter } from "next/navigation";
import { Suspense, useEffect, type ReactNode } from "react";

import { Skeleton } from "@/components/ui/skeleton";
import { ApiError } from "@/lib/api/errors";
import { useMe } from "@/lib/session";

function expired(error: unknown): boolean {
  return error instanceof ApiError && error.status === 401;
}

function Loading() {
  return (
    <div className="flex flex-1 flex-col gap-lg p-xl" aria-busy="true">
      <span className="sr-only">Loading your workspace…</span>
      <Skeleton className="h-[60px] w-full" />
      <Skeleton className="h-64 w-full max-w-[760px]" />
    </div>
  );
}

function Gate({ children }: { children: ReactNode }) {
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

  return me.data ? children : <Loading />;
}

/**
 * Renders the app for a signed-in user; any 401, from any request, returns them to sign-in.
 * Suspense: the gate (and every page under it) reads the URL, which only exists at request time.
 */
export function SessionGate({ children }: { children: ReactNode }) {
  return (
    <Suspense fallback={<Loading />}>
      <Gate>{children}</Gate>
    </Suspense>
  );
}
