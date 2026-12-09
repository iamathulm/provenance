"use client";

import { Lock, RefreshCw, RotateCcw, Search, Trash2 } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Pills } from "@/components/ui/pills";
import { StatusBadge, type VersionStatus } from "@/components/ui/status-badge";
import { Tag } from "@/components/ui/tag";
import { ApiError, toApiError } from "@/lib/api/errors";
import {
  statusOf,
  useDeleteDocument,
  useInvalidateDocuments,
  useRetryDocument,
  type Document,
} from "@/lib/documents";
import { useOnline } from "@/lib/online";
import { ACCEPT, uploadFile } from "@/lib/upload";

import { UploadDialog } from "./upload-dialog";

type Filter = "all" | "ready" | "processing" | "failed";

const FILTERS: { value: Filter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "ready", label: "Indexed" },
  { value: "processing", label: "Processing" },
  { value: "failed", label: "Failed" },
];

const LABEL: Record<VersionStatus, string> = {
  queued: "Queued",
  processing: "Processing",
  ready: "Indexed",
  partial: "Partial",
  failed: "Failed",
};

function matches(filter: Filter, status: VersionStatus): boolean {
  if (filter === "all") return true;
  if (filter === "processing") return status === "queued" || status === "processing";
  if (filter === "failed") return status === "failed" || status === "partial";
  return status === "ready";
}

function fileType(filename: string): string {
  const dot = filename.lastIndexOf(".");
  return dot < 0 ? "FILE" : filename.slice(dot + 1).toUpperCase();
}

/** Announces each settled status change once, politely; polling never repeats it. */
function useAnnouncements(documents: Document[]): string {
  const previous = useRef<Map<string, VersionStatus> | null>(null);
  const [message, setMessage] = useState("");
  useEffect(() => {
    const now = new Map(documents.map((d) => [d.id, statusOf(d)]));
    if (previous.current) {
      const changes = documents
        .filter((d) => {
          const before = previous.current?.get(d.id);
          return before !== undefined && before !== statusOf(d);
        })
        .map((d) => `${d.filename}: ${LABEL[statusOf(d)]}`);
      if (changes.length > 0) setMessage(changes.join(". "));
    }
    previous.current = now;
  }, [documents]);
  return message;
}

function Row({ workspaceId, document, online, onDelete }: {
  workspaceId: string;
  document: Document;
  online: boolean;
  onDelete: () => void;
}) {
  const retry = useRetryDocument(workspaceId);
  const refresh = useInvalidateDocuments(workspaceId);
  const [replacing, setReplacing] = useState(false);
  const status = statusOf(document);
  const version = document.latest_version;
  // The server's own words about OCR; a failed file shows only its error.
  const ocrNote = status === "failed" ? undefined : version.warnings.find((w) => w.code === "ocr")?.message;

  async function replace(file: File) {
    setReplacing(true);
    try {
      const response = await uploadFile(
        `/v1/workspaces/${workspaceId}/documents/${document.id}/versions`,
        file,
        () => {},
      );
      if (response.ok) toast.success(`${document.filename}: new version queued`);
      else toast.error(toApiError(response, await response.json().catch(() => undefined)).message);
    } catch {
      toast.error("Upload interrupted. Check your connection and retry.");
    } finally {
      setReplacing(false);
      await refresh();
    }
  }

  return (
    <li
      aria-label={document.filename}
      className="flex flex-col gap-md rounded-md border border-hairline bg-surface-card p-lg sm:flex-row sm:items-center"
    >
      <div className="flex min-w-0 flex-1 flex-col gap-sm">
        <Link
          href={`/w/${workspaceId}/documents/${document.id}`}
          className="text-xl leading-[1.4] font-semibold tracking-[-0.3px] break-all text-ink underline-offset-4 outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring"
        >
          {document.filename}
        </Link>
        <div className="flex flex-wrap items-center gap-sm">
          <StatusBadge status={status} />
          <Tag>{fileType(document.filename)}</Tag>
          {version.stage && (status === "processing" || status === "queued") ? (
            <span className="font-mono text-xs text-charcoal">{version.stage}</span>
          ) : null}
          {document.searchable && status !== "ready" ? (
            <span className="text-sm text-charcoal">Previous version stays searchable</span>
          ) : null}
        </div>
        {ocrNote ? <p className="text-sm text-charcoal">{String(ocrNote)}</p> : null}
        {version.error_message ? <p className="text-sm text-badge-error">{version.error_message}</p> : null}
        {retry.error instanceof ApiError ? <p className="text-sm text-badge-error">{retry.error.message}</p> : null}
      </div>
      <div className="flex gap-sm">
        {status === "failed" || status === "partial" ? (
          <Button
            variant="icon"
            aria-label={`Retry indexing ${document.filename}`}
            busy={retry.isPending}
            disabled={!online}
            onClick={() => retry.mutate(document.id)}
          >
            {retry.isPending ? null : <RotateCcw aria-hidden="true" />}
          </Button>
        ) : null}
        {document.protected ? (
          <span className="inline-flex items-center gap-xs text-sm text-charcoal">
            <Lock aria-hidden="true" className="size-4" />
            Demo document, read-only
          </span>
        ) : (
          <>
            <label
              className={
                online && !replacing
                  ? "inline-flex size-11 cursor-pointer items-center justify-center rounded-full border border-hairline bg-surface-card text-ink focus-within:ring-3 focus-within:ring-ring hover:bg-surface-bone lg:size-9"
                  : "inline-flex size-11 cursor-not-allowed items-center justify-center rounded-full border border-hairline bg-surface-card text-ink opacity-50 lg:size-9"
              }
            >
              <RefreshCw aria-hidden="true" className="size-4" />
              <input
                type="file"
                accept={ACCEPT}
                aria-label={`Replace ${document.filename}`}
                disabled={!online || replacing}
                className="sr-only"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  event.target.value = "";
                  if (file) void replace(file);
                }}
              />
            </label>
            <Button variant="icon" aria-label={`Delete ${document.filename}`} disabled={!online} onClick={onDelete}>
              <Trash2 aria-hidden="true" />
            </Button>
          </>
        )}
      </div>
    </li>
  );
}

export function DocumentList({ workspaceId, documents }: { workspaceId: string; documents: Document[] }) {
  const online = useOnline();
  const remove = useDeleteDocument(workspaceId);
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const [uploading, setUploading] = useState(false);
  const [deleting, setDeleting] = useState<Document | null>(null);
  const announcement = useAnnouncements(documents);
  const indexed = documents.filter((d) => statusOf(d) === "ready").length;
  const needle = query.trim().toLowerCase();
  const visible = documents.filter(
    (d) => matches(filter, statusOf(d)) && d.filename.toLowerCase().includes(needle),
  );

  return (
    <div className="flex flex-col gap-xl">
      <div className="flex flex-col gap-lg sm:flex-row sm:items-end sm:justify-between">
        <div className="flex flex-col gap-md">
          <h1 className="font-display text-5xl leading-none font-bold tracking-[-1px] text-ink">Documents</h1>
          {documents.length > 0 ? (
            <p className="text-base text-charcoal">
              {indexed} of {documents.length} files indexed
            </p>
          ) : null}
        </div>
        <div className="flex flex-col gap-xs sm:items-end">
          <Button variant="primary" disabled={!online} onClick={() => setUploading(true)}>
            Upload documents
          </Button>
          {!online ? <p className="text-sm text-mute">Uploads and deletes are paused while you&apos;re offline.</p> : null}
        </div>
      </div>

      <p data-testid="document-announcer" aria-live="polite" className="sr-only">
        {announcement}
      </p>

      {documents.length === 0 ? (
        <div className="flex flex-col gap-md rounded-lg border border-dashed border-charcoal bg-surface-bone p-xxl">
          <p className="text-lg leading-[1.56] font-semibold text-body">No documents yet.</p>
          <p className="text-base text-charcoal">
            PDF, DOCX, PPTX, TXT, CSV and XLSX up to 10 MB each. Spreadsheets also become tables you can
            ask totals and counts about.
          </p>
        </div>
      ) : (
        <>
          <div className="flex flex-col gap-md md:flex-row md:items-center md:justify-between">
            <Pills label="Status" options={FILTERS} value={filter} onChange={setFilter} />
            <div className="relative md:w-[320px]">
              <Search aria-hidden="true" className="pointer-events-none absolute top-1/2 left-lg size-4 -translate-y-1/2 text-charcoal" />
              <Input
                aria-label="Search documents"
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                className="pl-xxl"
              />
            </div>
          </div>
          {visible.length === 0 ? (
            <p className="text-base text-charcoal">No documents match this filter.</p>
          ) : (
            <ul className="flex flex-col gap-md">
              {visible.map((document) => (
                <Row
                  key={document.id}
                  workspaceId={workspaceId}
                  document={document}
                  online={online}
                  onDelete={() => setDeleting(document)}
                />
              ))}
            </ul>
          )}
        </>
      )}

      <UploadDialog
        workspaceId={workspaceId}
        existing={documents.map((d) => d.filename)}
        open={uploading}
        onOpenChange={setUploading}
      />
      <Dialog open={deleting !== null} onOpenChange={(open) => (open ? null : setDeleting(null))}>
        <DialogContent>
          <DialogTitle>Delete document</DialogTitle>
          <DialogDescription>
            Delete {deleting?.filename}? It is removed from search immediately.
          </DialogDescription>
          {remove.error instanceof ApiError ? <p role="alert" className="text-sm text-badge-error">{remove.error.message}</p> : null}
          <div className="flex flex-col-reverse gap-md sm:flex-row sm:justify-end">
            <Button variant="outline" onClick={() => setDeleting(null)}>
              Cancel
            </Button>
            <Button
              variant="dark"
              busy={remove.isPending}
              disabled={!online}
              onClick={() =>
                deleting &&
                remove.mutate(deleting.id, {
                  onSuccess: () => {
                    toast.success(`${deleting.filename} deleted`);
                    setDeleting(null);
                  },
                })
              }
            >
              Delete
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
