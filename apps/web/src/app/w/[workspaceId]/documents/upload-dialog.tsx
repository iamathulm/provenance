"use client";

import { CircleAlert, CircleCheck, FileUp, X } from "lucide-react";
import { useId, useState, type DragEvent } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { StarButton } from "@/components/motion/star-button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { toApiError } from "@/lib/api/errors";
import { useInvalidateDocuments } from "@/lib/documents";
import { useOnline } from "@/lib/online";
import { useMe } from "@/lib/session";
import { ACCEPT, uploadFile, validateFiles, type Checked, type Uploader } from "@/lib/upload";
import { cn } from "@/lib/utils";

type Item = Checked & { progress: number; state: "ready" | "sending" | "sent" | "failed" };

type Props = {
  workspaceId: string;
  existing: string[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  upload?: Uploader;
};

async function readBody(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return undefined;
  }
}

const DEMO_EMAIL_DOMAIN = "@provenance.local";

export function UploadDialog({ workspaceId, existing, open, onOpenChange, upload = uploadFile }: Props) {
  // Demo accounts are shared by every reviewer of the live demo (see DEMO_EMAIL_DOMAIN).
  const shared = useMe().data?.email.endsWith(DEMO_EMAIL_DOMAIN) ?? false;
  const online = useOnline();
  const refresh = useInvalidateDocuments(workspaceId);
  const [items, setItems] = useState<Item[]>([]);
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const inputId = useId();
  const sendable = items.filter((item) => !item.error && item.state === "ready");

  function add(files: File[]) {
    const kept = items.map((item) => item.file);
    const checked = validateFiles([...kept, ...files], existing).slice(kept.length);
    setItems((current) => [
      ...current,
      ...checked.map((c): Item => ({ ...c, progress: 0, state: c.error ? "failed" : "ready" })),
    ]);
  }

  function update(file: File, patch: Partial<Item>) {
    setItems((current) => current.map((item) => (item.file === file ? { ...item, ...patch } : item)));
  }

  async function send() {
    setBusy(true);
    let sent = 0;
    for (const item of sendable) {
      update(item.file, { state: "sending" });
      try {
        const response = await upload(`/v1/workspaces/${workspaceId}/documents`, item.file, (progress) =>
          update(item.file, { progress }),
        );
        if (response.ok) {
          sent += 1;
          update(item.file, { state: "sent", progress: 1 });
        } else {
          update(item.file, { state: "failed", error: toApiError(response, await readBody(response)).message });
        }
      } catch {
        update(item.file, { state: "failed", error: "Upload interrupted. Check your connection and retry." });
      }
    }
    setBusy(false);
    await refresh();
    if (sent > 0) toast.success(`${sent} ${sent === 1 ? "file" : "files"} queued for indexing`);
  }

  function close(next: boolean) {
    if (!next) setItems([]);
    onOpenChange(next);
  }

  function drop(event: DragEvent) {
    event.preventDefault();
    setDragging(false);
    add([...event.dataTransfer.files]);
  }

  const finished = items.length > 0 && items.every((item) => item.state === "sent" || item.state === "failed") && !busy;

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent>
        <DialogTitle>Upload documents</DialogTitle>
        <DialogDescription>
          PDF, DOCX, PPTX, TXT, CSV and XLSX up to 10 MB each. Files are searchable once they show
          Indexed.
        </DialogDescription>
        {shared ? (
          <p className="rounded-md bg-surface-bone p-md text-sm text-ink">
            This is a shared demo account: anyone using the demo can see these files. Don&apos;t upload
            private documents.
          </p>
        ) : null}
        <div
          onDragOver={(event) => {
            event.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={drop}
          className={cn(
            "flex flex-col items-center gap-md rounded-lg border border-dashed px-lg py-xxl text-center",
            dragging ? "border-hairline-strong bg-surface-card" : "border-charcoal bg-surface-bone",
          )}
        >
          <FileUp aria-hidden="true" className="size-6 text-charcoal" />
          <p className="text-sm text-charcoal">Drop files here, or</p>
          <label
            htmlFor={inputId}
            className="inline-flex h-11 cursor-pointer items-center rounded-full border border-hairline-strong bg-surface-card px-xl text-base font-semibold text-ink focus-within:ring-3 focus-within:ring-ring hover:bg-canvas"
          >
            Choose files
            <input
              id={inputId}
              type="file"
              multiple
              accept={ACCEPT}
              className="sr-only"
              onChange={(event) => {
                add([...(event.target.files ?? [])]);
                event.target.value = "";
              }}
            />
          </label>
        </div>
        {items.length > 0 ? (
          <ul aria-label="Selected files" className="flex flex-col divide-y divide-hairline rounded-md border border-hairline">
            {items.map((item) => (
              <li key={`${item.file.name}-${item.file.lastModified}`} className="flex items-start gap-md px-lg py-md">
                {item.state === "sent" ? (
                  <CircleCheck aria-hidden="true" className="mt-xxs size-4 shrink-0 text-badge-success" />
                ) : item.error ? (
                  <CircleAlert aria-hidden="true" className="mt-xxs size-4 shrink-0 text-badge-error" />
                ) : (
                  <FileUp aria-hidden="true" className="mt-xxs size-4 shrink-0 text-charcoal" />
                )}
                <div className="flex min-w-0 flex-1 flex-col gap-xs">
                  <span className="text-sm break-all text-ink">{item.file.name}</span>
                  {item.error ? <span className="text-sm text-badge-error">{item.error}</span> : null}
                  {item.state === "sending" ? (
                    <progress
                      aria-label={`Uploading ${item.file.name}`}
                      value={item.progress}
                      max={1}
                      className="h-xs w-full accent-ink"
                    />
                  ) : null}
                  {item.state === "sent" ? <span className="text-sm text-charcoal">Queued for indexing</span> : null}
                </div>
                {item.state === "ready" || (item.state === "failed" && !busy) ? (
                  <Button
                    variant="icon"
                    aria-label={`Remove ${item.file.name}`}
                    onClick={() => setItems((current) => current.filter((other) => other !== item))}
                  >
                    <X aria-hidden="true" />
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
        ) : null}
        <div className="flex flex-col-reverse gap-md sm:flex-row sm:justify-end">
          <Button variant="outline" onClick={() => close(false)}>
            {finished ? "Done" : "Cancel"}
          </Button>
          <StarButton tone="primary" busy={busy} disabled={!online || sendable.length === 0} onClick={send}>
            Upload files
          </StarButton>
        </div>
        {!online ? <p className="text-sm text-mute">Uploading is paused while you&apos;re offline.</p> : null}
      </DialogContent>
    </Dialog>
  );
}
