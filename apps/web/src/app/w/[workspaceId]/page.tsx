"use client";

import { useQuery } from "@tanstack/react-query";
import { useParams, useRouter } from "next/navigation";
import { useEffect } from "react";

import { api } from "@/lib/api/client";
import { unwrap } from "@/lib/api/errors";

/** Opens chat when the workspace has something to ask about, the document library otherwise. */
export default function WorkspaceHome() {
  const { workspaceId } = useParams<{ workspaceId: string }>();
  const router = useRouter();
  const ready = useQuery({
    queryKey: ["documents", workspaceId, "ready"],
    queryFn: async () =>
      unwrap(
        await api.GET("/v1/workspaces/{workspace_id}/documents", {
          params: { path: { workspace_id: workspaceId }, query: { status: "ready" } },
        }),
      ),
  });

  useEffect(() => {
    if (ready.data) {
      router.replace(`/w/${workspaceId}/${ready.data.length > 0 ? "chat" : "documents"}`);
    } else if (ready.isError) {
      router.replace(`/w/${workspaceId}/documents`);
    }
  }, [ready.data, ready.isError, router, workspaceId]);

  return <p className="sr-only">Opening workspace…</p>;
}
