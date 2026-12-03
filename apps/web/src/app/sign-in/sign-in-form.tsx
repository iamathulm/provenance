"use client";

import { CircleAlert } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ApiError } from "@/lib/api/errors";
import { useOnline } from "@/lib/online";
import { safeNext, useDemoSignIn, useSignIn } from "@/lib/session";

function failure(error: unknown): string {
  if (error instanceof ApiError && (error.status === 401 || error.status === 422)) {
    return "Email or password is incorrect."; // same words whether or not the account exists
  }
  if (error instanceof ApiError && error.status === 429) return error.message;
  return error instanceof ApiError ? error.message : "Sign-in failed. Try again.";
}

export function SignInForm({ next }: { next: string | null }) {
  const router = useRouter();
  const online = useOnline();
  const signIn = useSignIn();
  const demo = useDemoSignIn();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const emailId = useId();
  const passwordId = useId();
  const busy = signIn.isPending || demo.isPending;
  const error = signIn.error ?? demo.error;
  const destination = safeNext(next);
  // A reviewer on the live demo wants the demo button: it is the one primary action there.
  const demoMode = process.env.NEXT_PUBLIC_DEMO_MODE === "true";

  function submit(event: FormEvent) {
    event.preventDefault();
    demo.reset();
    signIn.mutate({ email, password }, { onSuccess: () => router.replace(destination) });
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-lg" noValidate>
      {error ? (
        <p
          role="alert"
          className="flex items-start gap-sm rounded-md border border-badge-error bg-surface-error px-lg py-md text-sm text-badge-error"
        >
          <CircleAlert aria-hidden="true" className="mt-xxs size-4 shrink-0" />
          {failure(error)}
        </p>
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
          autoComplete="current-password"
          required
          value={password}
          disabled={busy}
          onChange={(event) => setPassword(event.target.value)}
        />
      </div>
      <Button type="submit" variant={demoMode ? "dark" : "primary"} busy={signIn.isPending} disabled={!online || busy}>
        Sign in
      </Button>
      {demoMode ? (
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
      {!online ? (
        <p className="text-sm text-mute">Sign-in is paused while you&apos;re offline.</p>
      ) : null}
    </form>
  );
}
