"use client";

import { CircleAlert } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ApiError } from "@/lib/api/errors";
import { useOnline } from "@/lib/online";
import { safeNext, useDemoSignIn, useRegister, useSignIn } from "@/lib/session";

function rejectedCredentials(error: unknown): boolean {
  return error instanceof ApiError && (error.status === 401 || error.status === 422);
}

function signInFailure(error: unknown): string {
  if (rejectedCredentials(error)) {
    return "Email or password is incorrect. New here?"; // same words whether or not the account exists
  }
  return error instanceof ApiError ? error.message : "Sign-in failed. Try again.";
}

function registerFailure(error: unknown): string {
  if (error instanceof ApiError && error.status === 422) {
    return "Check the email address and use a password of at least 10 characters.";
  }
  return error instanceof ApiError ? error.message : "The account could not be created. Try again.";
}

type Props = { next: string | null; reason?: string | null };

export function SignInForm({ next, reason = null }: Props) {
  const router = useRouter();
  const online = useOnline();
  const signIn = useSignIn();
  const register = useRegister();
  const demo = useDemoSignIn();
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const nameId = useId();
  const emailId = useId();
  const passwordId = useId();
  const busy = signIn.isPending || register.isPending || demo.isPending;
  const failed = creating ? register.error : (signIn.error ?? demo.error);
  const destination = safeNext(next);
  // A reviewer on the live demo wants the demo button: it is the one primary action there.
  const demoMode = process.env.NEXT_PUBLIC_DEMO_MODE === "true";

  function switchMode() {
    signIn.reset();
    register.reset();
    demo.reset();
    setCreating(!creating);
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    demo.reset();
    if (creating) {
      register.mutate(
        { email, password, display_name: name.trim() },
        { onSuccess: () => router.replace(destination) },
      );
    } else {
      signIn.mutate({ email, password }, { onSuccess: () => router.replace(destination) });
    }
  }

  return (
    <>
      <h1 className="font-display text-5xl leading-none font-bold tracking-[-1px] text-ink">
        {creating ? "Create an account" : "Sign in"}
      </h1>
      <p className="mt-md mb-xl text-lg leading-[1.56] font-semibold text-body">
        {creating
          ? "Make workspaces of your own: only you can see their documents and conversations."
          : "Ask questions of your own documents and check every answer against its source."}
      </p>
      {reason === "create" && !creating ? (
        <p className="mb-lg rounded-md bg-surface-bone px-lg py-md text-sm text-body">
          The demo workspaces are shared. Sign in or create an account to make your own.
        </p>
      ) : null}
      <form onSubmit={submit} className="flex flex-col gap-lg" noValidate>
        {failed ? (
          <div
            role="alert"
            className="flex items-start gap-sm rounded-md border border-badge-error bg-surface-error px-lg py-md text-sm text-badge-error"
          >
            <CircleAlert aria-hidden="true" className="mt-xxs size-4 shrink-0" />
            <div className="flex flex-col items-start gap-xs">
              <p>{creating ? registerFailure(failed) : signInFailure(failed)}</p>
              {!creating && rejectedCredentials(signIn.error) ? (
                <button
                  type="button"
                  onClick={switchMode}
                  className="min-h-6 font-semibold underline underline-offset-4 outline-none focus-visible:ring-3 focus-visible:ring-ring"
                >
                  Create an account with this email
                </button>
              ) : null}
            </div>
          </div>
        ) : null}
        {creating ? (
          <div className="flex flex-col gap-sm">
            <label htmlFor={nameId} className="text-sm font-semibold text-ink">
              Name
            </label>
            <Input
              id={nameId}
              autoComplete="name"
              required
              maxLength={120}
              value={name}
              disabled={busy}
              onChange={(event) => setName(event.target.value)}
            />
          </div>
        ) : null}
        <div className="flex flex-col gap-sm">
          <label htmlFor={emailId} className="text-sm font-semibold text-ink">
            Email
          </label>
          <Input
            id={emailId}
            type="email"
            autoComplete="username"
            required
            value={email}
            disabled={busy}
            onChange={(event) => setEmail(event.target.value)}
          />
        </div>
        <div className="flex flex-col gap-sm">
          <label htmlFor={passwordId} className="text-sm font-semibold text-ink">
            Password
          </label>
          <Input
            id={passwordId}
            type="password"
            autoComplete={creating ? "new-password" : "current-password"}
            required
            minLength={creating ? 10 : undefined}
            value={password}
            disabled={busy}
            onChange={(event) => setPassword(event.target.value)}
          />
          {creating ? <p className="text-xs text-charcoal">At least 10 characters.</p> : null}
        </div>
        <Button
          type="submit"
          variant={demoMode && !creating ? "dark" : "primary"}
          busy={signIn.isPending || register.isPending}
          disabled={!online || busy}
        >
          {creating ? "Create account" : "Sign in"}
        </Button>
        {demoMode && !creating ? (
          <Button
            type="button"
            variant="primary"
            busy={demo.isPending}
            disabled={!online || busy}
            onClick={() => {
              signIn.reset();
              demo.mutate(undefined, { onSuccess: () => router.replace(destination) });
            }}
          >
            Continue as demo user
          </Button>
        ) : null}
        <Button type="button" variant="outline" disabled={busy} onClick={switchMode}>
          {creating ? "I already have an account" : "Create an account"}
        </Button>
        {!online ? (
          <p className="text-sm text-mute">Sign-in is paused while you&apos;re offline.</p>
        ) : null}
      </form>
    </>
  );
}
