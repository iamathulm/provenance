"use client";

import { useParams, useRouter } from "next/navigation";
import { useEffect, useRef } from "react";

import { Button } from "@/components/ui/button";
import { useConversations, useCreateConversation } from "@/lib/chat";

/**
 * Opens the most recent conversation, or starts the first one. The server lists only what the
 * signed-in visit may see (a demo visit sees just its own), so the latest one is always theirs.
 */
export default function ChatHome() {
  const { workspaceId } = useParams<{ workspaceId: string }>();
  const router = useRouter();
  const conversations = useConversations(workspaceId);
  const create = useCreateConversation(workspaceId);
  const started = useRef(false);

  useEffect(() => {
    if (!conversations.data || started.current) return;
    started.current = true;
    const latest = conversations.data[0];
    if (latest) router.replace(`/w/${workspaceId}/chat/${latest.id}`);
    else create.mutate(undefined, { onSuccess: (c) => router.replace(`/w/${workspaceId}/chat/${c.id}`) });
  }, [conversations.data, create, router, workspaceId]);

  if (conversations.isError || create.isError) {
    return (
      <div role="alert" className="mx-auto flex max-w-[760px] flex-col items-start gap-md px-lg py-xxl">
        <p className="text-lg text-badge-error">The conversation could not be opened.</p>
        <Button variant="dark" onClick={() => window.location.reload()}>
          Try again
        </Button>
      </div>
    );
  }
  return (
    <p role="status" className="mx-auto max-w-[760px] px-lg py-xxl text-base text-charcoal">
      Starting a conversation…
    </p>
  );
}
