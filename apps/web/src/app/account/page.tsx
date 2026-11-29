"use client";

import Link from "next/link";

import { SessionGate } from "@/components/session-gate";

import { AccountSettings } from "./account-settings";

export default function AccountPage() {
  return (
    <SessionGate>
      <header className="flex h-[60px] items-center border-b border-hairline px-lg">
        <Link
          href="/workspaces"
          className="inline-flex min-h-11 items-center font-display text-xl font-bold tracking-[-0.3px] text-ink outline-none focus-visible:ring-3 focus-visible:ring-ring"
        >
          Provenance
        </Link>
      </header>
      <main id="main" className="mx-auto w-full max-w-[1280px] flex-1 px-lg py-xxxl sm:px-xl">
        <AccountSettings />
      </main>
    </SessionGate>
  );
}
