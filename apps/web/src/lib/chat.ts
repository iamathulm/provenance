"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useRef, useState } from "react";

import { api, API_BASE } from "./api/client";
import { ApiError, networkError, toApiError, unwrap } from "./api/errors";
import type { components } from "./api/schema";
import { reportRequest } from "./online";
import { parseSse } from "./sse";

export type Message = components["schemas"]["MessageOut"];
export type Citation = components["schemas"]["CitationOut"];

const MARKER = /\[\s*(S\d+(?:\s*[,;]\s*S\d+)*)\s*\]/g;

/** Answer text with its `[S1]` markers replaced by the citations they point to. */
export function splitCitations(text: string, citations: Citation[]): (string | Citation)[] {
  const byId = new Map(citations.map((c) => [c.id, c]));
  const parts: (string | Citation)[] = [];
  let last = 0;
  for (const match of text.matchAll(MARKER)) {
    const known = match[1]
      .split(/[,;]/)
      .map((id) => byId.get(id.trim()))
      .filter((c): c is Citation => c !== undefined);
    if (known.length === 0) continue;
    if (match.index > last) parts.push(text.slice(last, match.index));
    parts.push(...known);
    last = match.index + match[0].length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return parts;
}

/** A source's name for a chip or list: its title and place, without saying the title twice. */
export function citationLabel(citation: Citation): string {
  let place = citation.location;
  if (place.startsWith(citation.title)) {
    place = place.slice(citation.title.length).replace(/^\s*(?:[·>›-]\s*)+/, "");
  }
  if (citation.kind === "rows") place = "query result"; // the query itself shows under the answer
  return place ? `${citation.title} · ${place}` : citation.title;
}

const conversationsKey =(workspaceId: string) => ["conversations", workspaceId] as const;
const messagesKey = (workspaceId: string, conversationId: string) =>
  ["conversations", workspaceId, conversationId, "messages"] as const;

export function useConversations(workspaceId: string) {
  return useQuery({
    queryKey: conversationsKey(workspaceId),
    queryFn: async () =>
      unwrap(
        await api.GET("/v1/workspaces/{workspace_id}/conversations", {
          params: { path: { workspace_id: workspaceId } },
        }),
      ),
  });
}

export function useCreateConversation(workspaceId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async () =>
      unwrap(
        await api.POST("/v1/workspaces/{workspace_id}/conversations", {
          params: { path: { workspace_id: workspaceId } },
          body: {},
        }),
      ),
    onSuccess: () => client.invalidateQueries({ queryKey: conversationsKey(workspaceId) }),
  });
}

export function useDeleteConversation(workspaceId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (conversationId: string) => {
      const result = await api.DELETE("/v1/workspaces/{workspace_id}/conversations/{conversation_id}", {
        params: { path: { workspace_id: workspaceId, conversation_id: conversationId } },
      });
      if (!result.response.ok) unwrap(result);
    },
    // Dropped from the cache at once: the chat page picks the next conversation from this list.
    onSuccess: (_data, conversationId) => {
      client.setQueryData<{ id: string }[]>(conversationsKey(workspaceId), (list) =>
        list?.filter((c) => c.id !== conversationId),
      );
      client.removeQueries({ queryKey: messagesKey(workspaceId, conversationId) });
    },
  });
}

export function useMessages(workspaceId: string, conversationId: string | null) {
  return useQuery({
    queryKey: messagesKey(workspaceId, conversationId ?? ""),
    enabled: conversationId !== null,
    queryFn: async () =>
      unwrap(
        await api.GET("/v1/workspaces/{workspace_id}/conversations/{conversation_id}/messages", {
          params: { path: { workspace_id: workspaceId, conversation_id: conversationId ?? "" } },
        }),
      ),
  });
}

export function useFeedback(workspaceId: string, conversationId: string) {
  const client = useQueryClient();
  const key = messagesKey(workspaceId, conversationId);
  return useMutation({
    mutationFn: async ({ messageId, rating }: { messageId: string; rating: "up" | "down" }) =>
      unwrap(
        await api.PUT(
          "/v1/workspaces/{workspace_id}/conversations/{conversation_id}/messages/{message_id}/feedback",
          {
            params: { path: { workspace_id: workspaceId, conversation_id: conversationId, message_id: messageId } },
            body: { rating },
          },
        ),
      ),
    // Optimistic: the pressed state follows the click; a failure puts the old rating back.
    onMutate: async ({ messageId, rating }) => {
      await client.cancelQueries({ queryKey: key });
      const previous = client.getQueryData<Message[]>(key);
      client.setQueryData<Message[]>(key, (messages) =>
        messages?.map((m) => (m.id === messageId ? { ...m, feedback: rating } : m)),
      );
      return { previous };
    },
    onError: (_error, _variables, context) => client.setQueryData(key, context?.previous),
  });
}

export function useSource(workspaceId: string, chunkId: string | null) {
  return useQuery({
    queryKey: ["sources", workspaceId, chunkId],
    enabled: chunkId !== null,
    retry: false,
    queryFn: async () =>
      unwrap(
        await api.GET("/v1/workspaces/{workspace_id}/sources/{chunk_id}", {
          params: { path: { workspace_id: workspaceId, chunk_id: chunkId ?? "" } },
        }),
      ),
  });
}

type AskFailure = { message: string; correlationId?: string };

type AskState = {
  question: string | null;
  stage: string | null;
  stages: string[]; // every stage reached, in order, for the thought line
  partial: string;
  final: Message | null;
  failure: AskFailure | null;
  busy: boolean;
  announcement: string; // for the polite live region; kept after the answer is stored
};

const IDLE: AskState = {
  question: null,
  stage: null,
  stages: [],
  partial: "",
  final: null,
  failure: null,
  busy: false,
  announcement: "",
};

const STAGES: Record<string, string> = {
  checking: "Checking the question…",
  searching: "Searching documents…",
  "querying tables": "Querying tables…",
  writing: "Writing the answer…",
  "checking citations": "Checking citations…",
};

export function stageLabel(stage: string | null): string {
  return STAGES[stage ?? ""] ?? "Working…";
}

/** Streams one answer over SSE; partial text is kept (and marked) if the stream fails. */
export function useAsk(workspaceId: string, conversationId: string) {
  const client = useQueryClient();
  const [state, setState] = useState<AskState>(IDLE);
  const running = useRef(false);

  const ask = useCallback(
    async (question: string): Promise<"answered" | "failed" | "skipped"> => {
      if (running.current) return "skipped";
      running.current = true;
      setState({ ...IDLE, question, busy: true, announcement: stageLabel(null) });
      const path = `/v1/workspaces/${workspaceId}/conversations/${conversationId}/messages`;
      let finished = false;
      let answered = false;
      try {
        const response = await fetch(`${window.location.origin}${API_BASE}${path}`, {
          method: "POST",
          credentials: "same-origin",
          headers: { "content-type": "application/json", accept: "text/event-stream" },
          body: JSON.stringify({ question }),
        });
        reportRequest(null);
        if (!response.ok || !response.body) {
          throw toApiError(response, await response.json().catch(() => undefined));
        }
        for await (const { event, data } of parseSse(response.body)) {
          if (event === "stage") {
            const stage = (data as { stage: string }).stage;
            setState((s) => ({
              ...s,
              stage,
              stages: s.stages.includes(stage) ? s.stages : [...s.stages, stage],
              announcement: stageLabel(stage),
            }));
          }
          else if (event === "token") {
            const text = (data as { text: string }).text;
            setState((s) => ({ ...s, partial: s.partial ? `${s.partial} ${text}` : text }));
          } else if (event === "final") {
            finished = true;
            answered = true;
            setState((s) => ({ ...s, final: data as Message, busy: false, stage: null, announcement: "Answer ready." }));
          } else if (event === "error") {
            const failure = data as { message: string; correlation_id?: string };
            finished = true;
            setState((s) => ({
              ...s,
              busy: false,
              failure: { message: failure.message, correlationId: failure.correlation_id },
              announcement: "Answer interrupted.",
            }));
          }
        }
        if (!finished) throw new TypeError("stream ended early");
      } catch (error) {
        const failure: AskFailure =
          error instanceof ApiError
            ? { message: error.message, correlationId: error.correlationId }
            : { message: "The connection dropped before the answer finished. Ask again to retry." };
        if (!(error instanceof ApiError) && !navigator.onLine) reportRequest(networkError());
        setState((s) => ({ ...s, busy: false, failure, announcement: "Answer interrupted." }));
      } finally {
        running.current = false;
        // The server names a new chat after its first question. Not awaited: the answer is here.
        void client.invalidateQueries({ queryKey: conversationsKey(workspaceId), exact: true });
        await client.invalidateQueries({ queryKey: messagesKey(workspaceId, conversationId) });
      }
      return answered ? "answered" : "failed";
    },
    [client, conversationId, workspaceId],
  );

  return { ...state, ask };
}
