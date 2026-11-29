"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import type { ReactNode } from "react";

import { AppShell } from "@/components/app-shell";
import { SessionGate } from "@/components/session-gate";
import { Skeleton } from "@/components/ui/skeleton";
import { ApiError } from "@/lib/api/errors";
import { useWorkspace } from "@/lib/workspaces";

function WorkspaceFrame({ children }: { children: ReactNode }) {
  const { workspaceId } = useParams<{ workspaceId: string }>();
  const workspace = useWorkspace(workspaceId);

  if (workspace.data) return <AppShell workspace={workspace.data}>{children}</AppShell>;
  if (workspace.isError) {
    const missing = workspace.error instanceof ApiError && workspace.error.status === 404;
    return (
      <main id="main" className="mx-auto flex max-w-[760px] flex-col gap-lg px-lg py-section">
        <h1 className="font-display text-5xl leading-none font-bold tracking-[-1px] text-ink">
          {missing ? "Workspace not found" : "Workspace unavailable"}
        </h1>
        <p className="text-lg text-body">
          {missing
            ? "It does not exist, or it belongs to someone else."
            : "It could not be loaded. Check your connection and try again."}
        </p>
        <Link href="/workspaces" className="text-link underline underline-offset-4">
          Back to your workspaces
        </Link>
      </main>
    );
  }
  return <Skeleton className="m-xl h-64" />;
}

export default function WorkspaceLayout({ children }: { children: ReactNode }) {
  return (
    <SessionGate>
      <WorkspaceFrame>{children}</WorkspaceFrame>
    </SessionGate>
  );
}
