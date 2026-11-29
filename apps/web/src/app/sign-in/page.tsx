"use client";

import { useSearchParams } from "next/navigation";
import { Suspense } from "react";

import { SignInForm } from "./sign-in-form";

function NextAwareForm() {
  return <SignInForm next={useSearchParams().get("next")} />;
}

export default function SignInPage() {
  return (
    <main id="main" className="flex flex-1 items-center justify-center px-lg py-section">
      <section className="w-full max-w-[440px] rounded-lg border border-hairline bg-surface-card p-xxl">
        <h1 className="font-display text-5xl leading-none font-bold tracking-[-1px] text-ink">
          Sign in
        </h1>
        <p className="mt-md mb-xl text-lg leading-[1.56] font-semibold text-body">
          Ask questions of your own documents and check every answer against its source.
        </p>
        <Suspense>
          <NextAwareForm />
        </Suspense>
      </section>
    </main>
  );
}
