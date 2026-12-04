"use client";

import { SessionGate } from "@/components/session-gate";

import { WorkspaceGrid } from "./workspace-grid";

export default function WorkspacesPage() {
  return (
    <SessionGate>
      <main id="main" className="mx-auto w-full max-w-[1280px] flex-1 px-lg py-xxxl sm:px-xl">
        <WorkspaceGrid />
      </main>
    </SessionGate>
  );
}
