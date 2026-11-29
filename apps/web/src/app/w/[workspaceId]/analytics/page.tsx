"use client";

import { useParams } from "next/navigation";

import { AnalyticsView } from "./analytics-view";

export default function AnalyticsPage() {
  const { workspaceId } = useParams<{ workspaceId: string }>();
  return (
    <div className="mx-auto w-full max-w-[1280px] px-lg py-xxxl sm:px-xl">
      <AnalyticsView workspaceId={workspaceId} />
    </div>
  );
}
