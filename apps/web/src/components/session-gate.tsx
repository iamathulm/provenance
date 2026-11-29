"use client";

import { useQueryClient } from "@tanstack/react-query";
import { usePathname, useRouter } from "next/navigation";
import { Suspense, useEffect, type ReactNode } from "react";

import { Button } from "@/components/ui/button";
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
    // Forget the expired account's data first: another user may sign in on this tab.
    const leave = () => {
      client.clear();
      router.replace(target);
    };
    if (expired(me.error)) leave();
    const queries = client.getQueryCache().subscribe((event) => {
      if (event.type === "updated" && expired(event.query.state.error)) leave();
    });
    const mutations = client.getMutationCache().subscribe((event) => {
      if (event.type === "updated" && expired(event.mutation.state.error)) leave();
    });
    return () => {
      queries();
      mutations();
    };
  }, [client, me.error, router, target]);

  if (me.data) return children;
  if (me.isError && !expired(me.error)) {
    return (
      <div role="alert" className="mx-auto flex max-w-[760px] flex-col items-start gap-md px-lg py-section">
        <p className="text-lg text-body">Your session could not be checked. The server may be restarting.</p>
        <Button variant="dark" onClick={() => void me.refetch()}>
          Try again
        </Button>
      </div>
    );
  }
  return <Loading />;
}

/**
 * Renders the app for a signed-in user; a 401 from any request or mutation returns them to sign-in.
 * Suspense: the gate (and every page under it) reads the URL, which only exists at request time.
 */
export function SessionGate({ children }: { children: ReactNode }) {
  return (
    <Suspense fallback={<Loading />}>
      <Gate>{children}</Gate>
    </Suspense>
  );
}
