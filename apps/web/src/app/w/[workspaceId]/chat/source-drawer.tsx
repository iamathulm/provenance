"use client";

import type { RefObject } from "react";

import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { ApiError } from "@/lib/api/errors";
import { useSource, type Citation } from "@/lib/chat";

/** The cited passage with the cited part marked; matching ignores case. */
function Highlighted({ text, excerpt }: { text: string; excerpt: string }) {
  const needle = excerpt.trim().toLowerCase();
  const start = needle ? text.toLowerCase().indexOf(needle) : -1;
  if (start < 0) return <>{text}</>;
  const end = start + needle.length;
  return (
    <>
      {text.slice(0, start)}
      <mark className="rounded-xs bg-highlight-citation px-xxs text-ink">{text.slice(start, end)}</mark>
      {text.slice(end)}
    </>
  );
}

function unavailable(error: unknown): string {
  if (error instanceof ApiError && (error.status === 410 || error.status === 404)) {
    return "This source is no longer available.";
  }
  return "The source could not be loaded. Try again.";
}

type Props = {
  workspaceId: string;
  citation: Citation | null;
  onClose: () => void;
  returnFocus: RefObject<HTMLElement | null>;
};

export function SourceDrawer({ workspaceId, citation, onClose, returnFocus }: Props) {
  const source = useSource(workspaceId, citation?.kind === "chunk" ? citation.chunk_id : null);
  const title = source.data?.filename ?? citation?.title ?? "Source";

  return (
    <Sheet open={citation !== null} onOpenChange={(open) => (open ? null : onClose())}>
      <SheetContent
        side="right"
        aria-describedby={undefined}
        onCloseAutoFocus={(event) => {
          // Return to the chip that opened the drawer, as the brief's focus rules require.
          event.preventDefault();
          returnFocus.current?.focus();
        }}
        className="gap-lg overflow-y-auto p-xl pt-xxxl"
      >
        <SheetTitle className="break-all">{title}</SheetTitle>
        {citation ? (
          <>
            <p className="font-mono text-[11px] text-charcoal">
              {citation.title} · {citation.location}
            </p>
            {citation.kind === "rows" ? (
              <blockquote className="rounded-md bg-surface-bone p-lg text-base leading-[1.5] whitespace-pre-wrap text-body">
                <mark className="rounded-xs bg-highlight-citation px-xxs text-ink">{citation.excerpt}</mark>
              </blockquote>
            ) : source.isPending ? (
              <Skeleton className="h-40" />
            ) : source.isError ? (
              <p role="alert" className="rounded-md border border-badge-error bg-surface-error p-lg text-sm text-badge-error">
                {unavailable(source.error)}
              </p>
            ) : (
              <>
                <blockquote className="rounded-md bg-surface-bone p-lg text-base leading-[1.5] whitespace-pre-wrap text-body">
                  <Highlighted text={source.data.text} excerpt={citation.excerpt} />
                </blockquote>
                <p className="font-mono text-[11px] text-charcoal">
                  support {citation.support.toFixed(2)}
                </p>
              </>
            )}
          </>
        ) : null}
      </SheetContent>
    </Sheet>
  );
}
