"use client";

import { useParams } from "next/navigation";

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useDocuments } from "@/lib/documents";

import { DocumentList } from "./document-list";

export default function DocumentsPage() {
  const { workspaceId } = useParams<{ workspaceId: string }>();
  const documents = useDocuments(workspaceId);

  return (
    <div className="mx-auto w-full max-w-[1280px] px-lg py-xxxl sm:px-xl">
      {documents.data ? (
        <DocumentList workspaceId={workspaceId} documents={documents.data} />
      ) : documents.isError ? (
        <div role="alert" className="flex flex-col items-start gap-md">
          <p className="text-lg text-badge-error">The document list could not be loaded.</p>
          <Button variant="dark" onClick={() => documents.refetch()}>
            Try again
          </Button>
        </div>
      ) : (
        <div className="flex flex-col gap-md" aria-busy="true">
          <span className="sr-only">Loading documents…</span>
          <Skeleton className="h-12 w-64" />
          <Skeleton className="h-24" />
          <Skeleton className="h-24" />
        </div>
      )}
    </div>
  );
}
