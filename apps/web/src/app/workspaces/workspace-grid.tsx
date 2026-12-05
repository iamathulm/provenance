"use client";

import { ArrowRight, Lock } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { StarButton } from "@/components/motion/star-button";
import { Skeleton } from "@/components/ui/skeleton";
import { useOnline } from "@/lib/online";
import { isDemoUser, useMe } from "@/lib/session";
import { useProfiles, useWorkspaces } from "@/lib/workspaces";

import { CreateWorkspaceDialog } from "./create-workspace-dialog";

const DATE = new Intl.DateTimeFormat("en", { day: "numeric", month: "short", year: "numeric" });

function fileCount(count: number): string {
  if (count === 0) return "No files yet";
  return `${count} ${count === 1 ? "file" : "files"}`;
}

export function WorkspaceGrid() {
  const online = useOnline();
  const workspaces = useWorkspaces();
  const profiles = useProfiles();
  const me = useMe();
  const [creating, setCreating] = useState(false);
  const demo = isDemoUser(me.data?.email);
  const profileName = (name: string) =>
    profiles.data?.find((p) => p.name === name)?.display_name ?? name;

  return (
    <div className="flex flex-col gap-xl">
      <div className="flex flex-col gap-lg sm:flex-row sm:items-end sm:justify-between">
        <div className="flex flex-col gap-md">
          <h1 className="font-display text-5xl leading-none font-bold tracking-[-1px] text-ink">
            Workspaces
          </h1>
          {me.data ? (
            <p className="flex items-center gap-sm text-base text-charcoal">
              <Lock aria-hidden="true" className="size-4" />
              {demo
                ? "Demo workspaces are shared with everyone trying the demo."
                : "Workspaces are private to you."}
            </p>
          ) : null}
        </div>
        <div className="flex flex-col gap-xs sm:items-end">
          {demo ? (
            <Link
              href={`/sign-in?next=${encodeURIComponent("/workspaces")}&reason=create`}
              className="inline-flex h-12 items-center justify-center rounded-full bg-primary px-xl text-base font-semibold text-on-primary outline-none hover:bg-primary-pressed focus-visible:ring-3 focus-visible:ring-ring"
            >
              Sign in to create a workspace
            </Link>
          ) : (
            <StarButton tone="primary" onClick={() => setCreating(true)} disabled={!online}>
              Create workspace
            </StarButton>
          )}
          {!online && !demo ? (
            <p className="text-sm text-mute">Creating a workspace is paused while you&apos;re offline.</p>
          ) : null}
        </div>
      </div>

      <section aria-label="Your workspaces" className="rounded-lg bg-surface-bone p-lg sm:p-xl">
        {workspaces.isPending ? (
          <div className="grid gap-lg sm:grid-cols-2 xl:grid-cols-3" aria-busy="true">
            <Skeleton className="h-32 bg-canvas" />
            <Skeleton className="h-32 bg-canvas" />
          </div>
        ) : workspaces.isError ? (
          <div role="alert" className="flex flex-col items-start gap-md">
            <p className="text-base text-badge-error">Your workspaces could not be loaded.</p>
            <Button variant="dark" onClick={() => workspaces.refetch()}>
              Try again
            </Button>
          </div>
        ) : workspaces.data.length === 0 ? (
          <p className="max-w-[60ch] text-lg leading-[1.56] font-semibold text-body">
            Create a workspace for one collection of documents, such as company policies or a set of
            research papers. Its uploads, answers and history stay inside it.
          </p>
        ) : (
          <ul className="grid gap-lg sm:grid-cols-2 xl:grid-cols-3">
            {workspaces.data.map((workspace) => (
              <li key={workspace.id}>
                <Link
                  href={`/w/${workspace.id}`}
                  className="group flex h-full flex-col gap-md rounded-md border border-hairline bg-canvas p-xl outline-none hover:border-hairline-strong focus-visible:ring-3 focus-visible:ring-ring"
                >
                  <span className="text-2xl leading-[1.33] font-semibold tracking-[-0.35px] text-ink">
                    {workspace.name}
                  </span>
                  <span className="text-sm text-charcoal">
                    {profileName(workspace.profile)} · {fileCount(workspace.document_count)}
                  </span>
                  <span className="mt-auto flex items-center justify-between text-sm text-mute">
                    Created {DATE.format(new Date(workspace.created_at))}
                    <ArrowRight aria-hidden="true" className="size-4 text-ink" />
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
      <CreateWorkspaceDialog open={creating} onOpenChange={setCreating} />
    </div>
  );
}
