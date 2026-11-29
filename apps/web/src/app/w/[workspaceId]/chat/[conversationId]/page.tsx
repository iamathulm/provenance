"use client";

import { useParams } from "next/navigation";

import { ChatView } from "../chat-view";

export default function ConversationPage() {
  const { workspaceId, conversationId } = useParams<{ workspaceId: string; conversationId: string }>();
  return <ChatView workspaceId={workspaceId} conversationId={conversationId} />;
}
