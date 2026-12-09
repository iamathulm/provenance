"use client";

import { ArrowLeft, Info, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { CodeBlock } from "@/components/ui/code-block";
import { Skeleton } from "@/components/ui/skeleton";
import { StatusBadge } from "@/components/ui/status-badge";
import { ApiError } from "@/lib/api/errors";
import { openOriginal, statusOf, useChunks, useDocument } from "@/lib/documents";
import { useOnline } from "@/lib/online";
import { cn } from "@/lib/utils";

const DATE = new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short" });

export function DocumentDetail({ workspaceId, documentId }: { workspaceId: string; documentId: string }) {
  const online = useOnline();
  const document = useDocument(workspaceId, documentId);
  const searchable = document.data?.searchable ?? false;
  const chunks = useChunks(workspaceId, documentId, searchable);
  const [opening, setOpening] = useState(false);
  const [openError, setOpenError] = useState<string | null>(null);

  if (document.isPending) return <Skeleton className="h-64 w-full max-w-[760px]" />;
  if (document.isError) {
    const gone = document.error instanceof ApiError && document.error.status === 404;
    return (
      <div role="alert" className="flex flex-col gap-md">
        <p className="text-lg text-badge-error">
          {gone ? "This document was deleted or is not in this workspace." : "The document could not be loaded."}
        </p>
        <Link href={`/w/${workspaceId}/documents`} className="text-link underline underline-offset-4">
          Back to documents
        </Link>
      </div>
    );
  }

  const doc = document.data;
  const version = doc.latest_version;
  const onlyOcr = version.warnings.every((warning) => warning.code === "ocr");
  const stats = [
    ["Version", String(version.number)],
    ["Pages or sections", version.page_count === null ? "–" : String(version.page_count)],
    ["Chunks", version.chunk_count === null ? "–" : String(version.chunk_count)],
    ["Uploaded", DATE.format(new Date(doc.created_at))],
  ];

  async function open() {
    setOpening(true);
    setOpenError(null);
    try {
      await openOriginal(workspaceId, version.stored_file_id);
    } catch (error) {
      setOpenError(error instanceof ApiError ? error.message : "The file could not be opened.");
    } finally {
      setOpening(false);
    }
  }

  return (
    <div className="flex flex-col gap-xl">
      <Button variant="ghost" asChild className="self-start">
        <Link href={`/w/${workspaceId}/documents`}>
          <ArrowLeft aria-hidden="true" />
          Documents
        </Link>
      </Button>
      <div className="flex flex-col gap-md sm:flex-row sm:items-start sm:justify-between">
        <div className="flex min-w-0 flex-col gap-sm">
          <h1 className="text-2xl leading-[1.33] font-semibold tracking-[-0.35px] break-all text-ink">
            {doc.filename}
          </h1>
          <StatusBadge status={statusOf(doc)} className="self-start" />
        </div>
        <div className="flex flex-col gap-xs sm:items-end">
          <Button variant="dark" busy={opening} disabled={!online} onClick={open}>
            Open original
          </Button>
          {openError ? <p className="text-sm text-badge-error">{openError}</p> : null}
        </div>
      </div>

      {version.error_message ? (
        <p role="alert" className="flex items-start gap-sm rounded-md border border-badge-error bg-surface-error p-lg text-sm text-badge-error">
          <TriangleAlert aria-hidden="true" className="mt-xxs size-4 shrink-0" />
          {version.error_message}
        </p>
      ) : null}
      {version.warnings.length > 0 ? (
        <div
          className={cn(
            "flex flex-col gap-sm rounded-md border p-lg text-sm",
            onlyOcr ? "border-hairline bg-surface-card text-body" : "border-badge-warning bg-surface-warning text-badge-warning",
          )}
        >
          <p className="flex items-center gap-sm font-semibold">
            {onlyOcr ? <Info aria-hidden="true" className="size-4" /> : <TriangleAlert aria-hidden="true" className="size-4" />}
            {onlyOcr ? "How this file was read" : "Extraction warnings"}
          </p>
          <ul className="list-disc pl-xl">
            {version.warnings.map((warning, index) => (
              <li key={index}>{String(warning.message ?? warning.code ?? "Partial extraction")}</li>
            ))}
          </ul>
        </div>
      ) : null}

      <dl className="grid grid-cols-2 gap-md rounded-lg bg-surface-bone p-lg sm:grid-cols-4">
        {stats.map(([label, value]) => (
          <div key={label} className="flex flex-col gap-xs rounded-md bg-canvas p-lg">
            <dt className="text-sm text-charcoal">{label}</dt>
            <dd className="font-mono text-lg text-ink">{value}</dd>
          </div>
        ))}
      </dl>

      <section aria-labelledby="chunks-heading" className="flex flex-col gap-md">
        <h2 id="chunks-heading" className="text-xl leading-[1.4] font-semibold tracking-[-0.3px] text-ink">
          Indexed passages
        </h2>
        {!searchable ? (
          <p className="text-base text-charcoal">Passages appear once the document is indexed.</p>
        ) : chunks.isPending ? (
          <Skeleton className="h-40" />
        ) : chunks.isError ? (
          <p className="text-base text-badge-error">Passages could not be loaded.</p>
        ) : (
          <ol className="flex flex-col gap-md">
            {chunks.data.map((chunk) => (
              <li key={chunk.id} className="grid gap-md lg:grid-cols-2">
                <blockquote className="rounded-md bg-surface-bone p-lg text-base leading-[1.5] text-body">
                  <span className="mb-sm block font-mono text-[11px] text-charcoal">{chunk.anchor.label}</span>
                  {chunk.text}
                </blockquote>
                <CodeBlock label={`Passage ${chunk.ordinal} metadata`}>
                  {JSON.stringify({ id: chunk.id, ordinal: chunk.ordinal, tokens: chunk.token_count, anchor: chunk.anchor }, null, 2)}
                </CodeBlock>
              </li>
            ))}
          </ol>
        )}
      </section>
    </div>
  );
}
