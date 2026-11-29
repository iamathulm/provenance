"use client";

import { useParams } from "next/navigation";

import { DocumentDetail } from "./document-detail";

export default function DocumentPage() {
  const { workspaceId, documentId } = useParams<{ workspaceId: string; documentId: string }>();
  return (
    <div className="mx-auto w-full max-w-[1280px] px-lg py-xxxl sm:px-xl">
      <DocumentDetail workspaceId={workspaceId} documentId={documentId} />
    </div>
  );
}
