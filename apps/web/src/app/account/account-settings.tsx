"use client";

import { useRouter } from "next/navigation";
import { useId, useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Pills } from "@/components/ui/pills";
import { ApiError } from "@/lib/api/errors";
import { useOnline } from "@/lib/online";
import { isDemoUser, useDeleteAccount, useMe, useSignOut } from "@/lib/session";
import { useTheme, type Theme } from "@/lib/theme";

const THEMES: { value: Theme; label: string }[] = [
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
  { value: "system", label: "System" },
];

function DeleteAccount({ demo }: { demo: boolean }) {
  const online = useOnline();
  const remove = useDeleteAccount();
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState("");
  const inputId = useId();

  function toggle(next: boolean) {
    setOpen(next);
    setPassword("");
    remove.reset();
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!password || !online) return;
    // A full page load, so nothing of the account stays in this tab's memory.
    remove.mutate(password, { onSuccess: () => window.location.replace("/") });
  }

  return (
    <section className="flex flex-col items-start gap-md rounded-md border border-hairline bg-surface-card p-xl">
      <h2 className="text-xl leading-[1.4] font-semibold tracking-[-0.3px] text-ink">Delete your account</h2>
      {demo ? (
        <p className="text-sm text-charcoal">The shared demo account cannot be deleted.</p>
      ) : (
        <>
          <p className="text-sm text-charcoal">
            Removes your account, workspaces, documents and conversations. Timing records without your content, and
            the database&apos;s short restore history, remain for a while.
          </p>
          <Button variant="outline" disabled={!online} onClick={() => toggle(true)}>
            Delete account
          </Button>
        </>
      )}
      <Dialog open={open} onOpenChange={toggle}>
        <DialogContent>
          <DialogTitle>Delete account</DialogTitle>
          <DialogDescription>
            Your account and every workspace, document and conversation in it are removed. This cannot be undone.
          </DialogDescription>
          <form onSubmit={submit} className="flex flex-col gap-md" noValidate>
            <label htmlFor={inputId} className="text-sm font-semibold text-ink">
              Password
            </label>
            <Input
              id={inputId}
              type="password"
              autoComplete="current-password"
              maxLength={128}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            {remove.error ? (
              <p role="alert" className="text-sm text-badge-error">
                {remove.error instanceof ApiError ? remove.error.message : "The account could not be deleted."}
              </p>
            ) : null}
            <div className="flex flex-col-reverse gap-md sm:flex-row sm:justify-end">
              <Button variant="outline" onClick={() => toggle(false)} type="button">
                Cancel
              </Button>
              <Button type="submit" variant="dark" busy={remove.isPending} disabled={!online || !password}>
                Delete permanently
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </section>
  );
}

/** Theme changes apply at once: there is nothing to save, so no Save button. */
export function AccountSettings() {
  const router = useRouter();
  const me = useMe();
  const signOut = useSignOut();
  const [theme, setTheme] = useTheme();

  return (
    <div className="flex max-w-[760px] flex-col gap-xl">
      <h1 className="font-display text-5xl leading-none font-bold tracking-[-1px] text-ink">Account</h1>
      <section className="flex flex-col gap-sm rounded-md border border-hairline bg-surface-card p-xl">
        <h2 className="text-xl leading-[1.4] font-semibold tracking-[-0.3px] text-ink">Signed in as</h2>
        <p className="text-base text-body">{me.data?.display_name}</p>
        <p className="font-mono text-sm text-charcoal">{me.data?.email}</p>
      </section>
      <section className="flex flex-col gap-md rounded-md border border-hairline bg-surface-card p-xl">
        <h2 className="text-xl leading-[1.4] font-semibold tracking-[-0.3px] text-ink">Theme</h2>
        <Pills label="Theme" options={THEMES} value={theme} onChange={setTheme} />
        <p className="text-sm text-charcoal">System follows your device setting. Stored in this browser only.</p>
      </section>
      <Button
        variant="outline"
        className="self-start"
        busy={signOut.isPending}
        onClick={() => signOut.mutate(undefined, { onSettled: () => router.replace("/sign-in") })}
      >
        Sign out
      </Button>
      <DeleteAccount demo={isDemoUser(me.data?.email)} />
    </div>
  );
}
