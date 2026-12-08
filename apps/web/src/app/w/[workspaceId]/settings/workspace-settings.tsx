"use client";

import { TriangleAlert } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useState, type FormEvent } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Pills } from "@/components/ui/pills";
import { Skeleton } from "@/components/ui/skeleton";
import { ApiError } from "@/lib/api/errors";
import { useDocuments } from "@/lib/documents";
import { useOnline } from "@/lib/online";
import { isDemoUser, useMe } from "@/lib/session";
import {
  useDeleteWorkspace,
  useProfiles,
  useUpdateWorkspace,
  useWorkspace,
  type Workspace,
} from "@/lib/workspaces";

function SettingsForm({ workspace }: { workspace: Workspace }) {
  const online = useOnline();
  const profiles = useProfiles();
  const documents = useDocuments(workspace.id);
  const update = useUpdateWorkspace(workspace.id);
  const [name, setName] = useState(workspace.name);
  const [profile, setProfile] = useState(workspace.profile);
  const [confirming, setConfirming] = useState(false);
  const nameId = useId();
  const count = documents.data?.length ?? 0;
  const options = (profiles.data ?? []).map((p) => ({ value: p.name, label: p.display_name }));
  const description = profiles.data?.find((p) => p.name === profile)?.description;

  function changes(): { name?: string; profile?: string } {
    return {
      ...(name.trim() && name.trim() !== workspace.name ? { name: name.trim() } : {}),
      ...(profile !== workspace.profile ? { profile } : {}),
    };
  }

  function save() {
    update.mutate(changes(), {
      onSuccess: () => {
        setConfirming(false);
        toast.success("Workspace settings saved");
      },
    });
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (Object.keys(changes()).length === 0) return;
    if (profile !== workspace.profile) setConfirming(true);
    else save();
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-xl" noValidate>
      <section className="flex flex-col gap-md rounded-md border border-hairline bg-surface-card p-xl">
        <h2 className="text-xl leading-[1.4] font-semibold tracking-[-0.3px] text-ink">Workspace identity</h2>
        <label htmlFor={nameId} className="text-sm font-semibold text-ink">
          Name
        </label>
        <Input id={nameId} value={name} maxLength={120} onChange={(e) => setName(e.target.value)} className="max-w-[420px]" />
      </section>

      <section className="flex flex-col gap-md rounded-md border border-hairline bg-surface-card p-xl">
        <h2 className="text-xl leading-[1.4] font-semibold tracking-[-0.3px] text-ink">Document type</h2>
        <p className="text-sm text-charcoal">
          Sets how documents are split into passages. Changing it re-indexes every document in the workspace.
        </p>
        {options.length > 0 ? <Pills label="Document type" options={options} value={profile} onChange={setProfile} /> : null}
        {description ? <p className="text-sm text-charcoal">{description}</p> : null}
        {profile !== workspace.profile ? (
          <p className="flex items-center gap-sm text-sm text-badge-warning">
            <TriangleAlert aria-hidden="true" className="size-4" />
            Saving re-indexes {count} {count === 1 ? "document" : "documents"}.
          </p>
        ) : null}
      </section>

      {update.error && !confirming ? (
        <p role="alert" className="text-sm text-badge-error">
          {update.error instanceof ApiError ? update.error.message : "Settings could not be saved."}
        </p>
      ) : null}
      <div className="flex flex-col gap-xs sm:items-start">
        <Button type="submit" variant="dark" busy={update.isPending && !confirming} disabled={!online}>
          Save changes
        </Button>
        {!online ? <p className="text-sm text-mute">Saving is paused while you&apos;re offline.</p> : null}
      </div>

      <Dialog open={confirming} onOpenChange={setConfirming}>
        <DialogContent>
          <DialogTitle>Re-index documents?</DialogTitle>
          <DialogDescription>
            Changing the document type re-indexes all {count} documents. They stay searchable on the current
            index until each finishes.
          </DialogDescription>
          {update.error ? (
            <p role="alert" className="text-sm text-badge-error">
              {update.error instanceof ApiError ? update.error.message : "Settings could not be saved."}
            </p>
          ) : null}
          <p className="text-sm text-charcoal">
            Follow progress on the{" "}
            <Link href={`/w/${workspace.id}/documents`} className="text-link underline underline-offset-4">
              Documents
            </Link>{" "}
            page.
          </p>
          <div className="flex flex-col-reverse gap-md sm:flex-row sm:justify-end">
            <Button variant="outline" onClick={() => setConfirming(false)}>
              Cancel
            </Button>
            <Button variant="dark" busy={update.isPending} disabled={!online} onClick={save}>
              Re-index and save
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </form>
  );
}

function DeleteWorkspace({ workspace }: { workspace: Workspace }) {
  const router = useRouter();
  const online = useOnline();
  const demo = isDemoUser(useMe().data?.email);
  const remove = useDeleteWorkspace(workspace.id);
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const inputId = useId();

  function toggle(next: boolean) {
    setOpen(next);
    setTyped("");
    remove.reset();
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (typed !== workspace.name || !online) return;
    remove.mutate(undefined, {
      onSuccess: () => {
        setOpen(false);
        toast.success("Workspace deleted");
        router.replace("/workspaces");
      },
    });
  }

  return (
    <section className="flex flex-col items-start gap-md rounded-md border border-hairline bg-surface-card p-xl">
      <h2 className="text-xl leading-[1.4] font-semibold tracking-[-0.3px] text-ink">Delete this workspace</h2>
      {demo ? (
        <p className="text-sm text-charcoal">The shared demo workspaces cannot be deleted.</p>
      ) : (
        <>
          <p className="text-sm text-charcoal">Removes its documents, original files and conversations for good.</p>
          <Button variant="outline" disabled={!online} onClick={() => toggle(true)}>
            Delete workspace
          </Button>
        </>
      )}
      <Dialog open={open} onOpenChange={toggle}>
        <DialogContent>
          <DialogTitle>Delete workspace</DialogTitle>
          <DialogDescription>
            Every document, original file, table and conversation in {workspace.name} is removed. This cannot be
            undone.
          </DialogDescription>
          <form onSubmit={submit} className="flex flex-col gap-md" noValidate>
            <label htmlFor={inputId} className="text-sm font-semibold text-ink">
              Type {workspace.name} to confirm
            </label>
            <Input id={inputId} value={typed} autoComplete="off" onChange={(e) => setTyped(e.target.value)} />
            {remove.error ? (
              <p role="alert" className="text-sm text-badge-error">
                {remove.error instanceof ApiError ? remove.error.message : "The workspace could not be deleted."}
              </p>
            ) : null}
            <div className="flex flex-col-reverse gap-md sm:flex-row sm:justify-end">
              <Button variant="outline" onClick={() => toggle(false)} type="button">
                Cancel
              </Button>
              <Button type="submit" variant="dark" busy={remove.isPending} disabled={!online || typed !== workspace.name}>
                Delete permanently
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </section>
  );
}

export function WorkspaceSettings({ workspaceId }: { workspaceId: string }) {
  const workspace = useWorkspace(workspaceId);
  return (
    <div className="flex max-w-[760px] flex-col gap-xl">
      <h1 className="font-display text-5xl leading-none font-bold tracking-[-1px] text-ink">Settings</h1>
      {workspace.data ? (
        <>
          {/* Keyed by the saved values, so the form resets to them after a save elsewhere. */}
          <SettingsForm key={`${workspace.data.name}-${workspace.data.profile}`} workspace={workspace.data} />
          <DeleteWorkspace workspace={workspace.data} />
        </>
      ) : (
        <Skeleton className="h-64" />
      )}
    </div>
  );
}
