"use client";

import { useParams } from "next/navigation";

import { WorkspaceSettings } from "./workspace-settings";

export default function SettingsPage() {
  const { workspaceId } = useParams<{ workspaceId: string }>();
  return (
    <div className="mx-auto w-full max-w-[1280px] px-lg py-xxxl sm:px-xl">
      <WorkspaceSettings workspaceId={workspaceId} />
    </div>
  );
}
