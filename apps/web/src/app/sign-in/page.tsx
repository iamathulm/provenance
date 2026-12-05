"use client";

import { useSearchParams } from "next/navigation";
import { Suspense } from "react";

import { SignInForm } from "./sign-in-form";

function NextAwareForm() {
  const params = useSearchParams();
  return <SignInForm next={params.get("next")} reason={params.get("reason")} />;
}

export default function SignInPage() {
  return (
    <main id="main" className="flex flex-1 items-center justify-center px-lg py-section">
      <section className="w-full max-w-[440px] rounded-lg border border-hairline bg-surface-card p-xxl">
        <Suspense>
          <NextAwareForm />
        </Suspense>
      </section>
    </main>
  );
}
