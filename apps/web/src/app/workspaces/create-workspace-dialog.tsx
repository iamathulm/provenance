"use client";

import { useRouter } from "next/navigation";
import { useId, useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Pills } from "@/components/ui/pills";
import { ApiError } from "@/lib/api/errors";
import { useOnline } from "@/lib/online";
import { useCreateWorkspace, useProfiles } from "@/lib/workspaces";

type Props = { open: boolean; onOpenChange: (open: boolean) => void };

export function CreateWorkspaceDialog({ open, onOpenChange }: Props) {
  const router = useRouter();
  const online = useOnline();
  const profiles = useProfiles();
  const create = useCreateWorkspace();
  const [name, setName] = useState("");
  const [profile, setProfile] = useState("company");
  const [invalid, setInvalid] = useState(false);
  const nameId = useId();

  function submit(event: FormEvent) {
    event.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      setInvalid(true);
      return;
    }
    create.mutate(
      { name: trimmed, profile },
      {
        onSuccess: (workspace) => {
          // Close first: Next keeps this route mounted (hidden) after navigating away, and an open
          // dialog portal would follow the user to the next page.
          onOpenChange(false);
          setName("");
          router.push(`/w/${workspace.id}/documents`);
        },
      },
    );
  }

  const error = invalid
    ? "Give the workspace a name."
    : create.error instanceof ApiError
      ? create.error.message
      : create.error
        ? "The workspace could not be created. Try again."
        : null;
  const options = (profiles.data ?? []).map((p) => ({ value: p.name, label: p.display_name }));
  const description = profiles.data?.find((p) => p.name === profile)?.description;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogTitle>Create workspace</DialogTitle>
        <DialogDescription>
          Only you can see a workspace, its documents and its conversations.
        </DialogDescription>
        <form onSubmit={submit} className="flex flex-col gap-lg" noValidate>
          <div className="flex flex-col gap-sm">
            <label htmlFor={nameId} className="text-sm font-semibold text-ink">
              Name
            </label>
            <Input
              id={nameId}
              value={name}
              maxLength={120}
              aria-invalid={invalid || undefined}
              aria-describedby={error ? `${nameId}-error` : undefined}
              onChange={(event) => {
                setName(event.target.value);
                setInvalid(false);
              }}
            />
            {error ? (
              <p id={`${nameId}-error`} role="alert" className="text-sm text-badge-error">
                {error}
              </p>
            ) : null}
          </div>
          {options.length > 0 ? (
            <div className="flex flex-col gap-sm">
              <span className="text-sm font-semibold text-ink">Document type</span>
              <Pills label="Document type" options={options} value={profile} onChange={setProfile} />
              {description ? <p className="text-sm text-charcoal">{description}</p> : null}
            </div>
          ) : null}
          <div className="flex flex-col-reverse gap-md sm:flex-row sm:justify-end">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="dark" busy={create.isPending} disabled={!online}>
              Create
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
