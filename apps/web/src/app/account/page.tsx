"use client";

import { SessionGate } from "@/components/session-gate";

import { AccountSettings } from "./account-settings";

export default function AccountPage() {
  return (
    <SessionGate>
      <main id="main" className="mx-auto w-full max-w-[1280px] flex-1 px-lg py-xxxl sm:px-xl">
        <AccountSettings />
      </main>
    </SessionGate>
  );
}
