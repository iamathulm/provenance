"use client";

import { SessionGate } from "@/components/session-gate";

import { OperatorView } from "./operator-view";

export default function OperatorPage() {
  return (
    <SessionGate>
      <main id="main" className="mx-auto w-full max-w-[1280px] flex-1 px-lg py-xxxl sm:px-xl">
        <OperatorView />
      </main>
    </SessionGate>
  );
}
