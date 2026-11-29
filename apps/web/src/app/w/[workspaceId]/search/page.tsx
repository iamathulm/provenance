"use client";

import { useParams } from "next/navigation";

import { SearchExplorer } from "./search-explorer";

export default function SearchPage() {
  const { workspaceId } = useParams<{ workspaceId: string }>();
  return (
    <div className="mx-auto w-full max-w-[1280px] px-lg py-xxxl sm:px-xl">
      <SearchExplorer workspaceId={workspaceId} />
    </div>
  );
}
