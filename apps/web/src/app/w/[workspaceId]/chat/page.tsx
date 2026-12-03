"use client";

import { useParams, useRouter } from "next/navigation";
import { useEffect, useRef } from "react";

import { Button } from "@/components/ui/button";
import { useConversations, useCreateConversation } from "@/lib/chat";
import { isDemoUser, useMe } from "@/lib/session";

/**
 * Opens the most recent conversation, or starts the first one. On the shared demo account the
 * latest conversation is some earlier visitor's (or a check's), so a visitor starts fresh instead:
 * an empty latest conversation is reused, otherwise a new one is created.
 */
export default function ChatHome() {
  const { workspaceId } = useParams<{ workspaceId: string }>();
  const router = useRouter();
  const conversations = useConversations(workspaceId);
  const create = useCreateConversation(workspaceId);
  const me = useMe();
  const started = useRef(false);

  useEffect(() => {
    if (!conversations.data || (me.isPending && !me.isError) || started.current) return;
    started.current = true;
    const latest = conversations.data[0];
    const reusable = latest && (!isDemoUser(me.data?.email) || latest.message_count === 0);
    if (reusable) router.replace(`/w/${workspaceId}/chat/${latest.id}`);
    else create.mutate(undefined, { onSuccess: (c) => router.replace(`/w/${workspaceId}/chat/${c.id}`) });
  }, [conversations.data, create, me.data, me.isError, me.isPending, router, workspaceId]);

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
