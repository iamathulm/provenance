"use client";

import { CircleAlert } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  stageLabel,
  useAsk,
  useConversations,
  useCreateConversation,
  useFeedback,
  useMessages,
  type Citation,
} from "@/lib/chat";
import { useOnline } from "@/lib/online";
import { useWorkspace } from "@/lib/workspaces";

import { Answer, AnswerText } from "./answer";
import { Thinking } from "@/components/motion/thinking";

import { Composer } from "./composer";
import { SourceDrawer } from "./source-drawer";

// Labelled as examples: they are questions the demo corpora can answer, not suggestions about yours.
const EXAMPLES: Record<string, string[]> = {
  company: [
    "When must a pilot land after a battery fault?",
    "What is the total headcount across all teams?",
    "How long are Harrier Mini batteries covered by warranty?",
  ],
  research: [
    "How does Ragas estimate answer relevance?",
    "What is reciprocal rank fusion used for?",
    "Which model does Adaptive-RAG train as its query-complexity classifier?",
  ],
};

function Question({ text }: { text: string }) {
  return (
    <p className="self-end rounded-lg bg-surface-bone px-lg py-md text-base text-ink sm:max-w-[80%]">{text}</p>
  );
}

export function ChatView({ workspaceId, conversationId }: { workspaceId: string; conversationId: string }) {
  const router = useRouter();
  const online = useOnline();
  const workspace = useWorkspace(workspaceId);
  const conversations = useConversations(workspaceId);
  const create = useCreateConversation(workspaceId);
  const messages = useMessages(workspaceId, conversationId);
  const feedback = useFeedback(workspaceId, conversationId);
  const asking = useAsk(workspaceId, conversationId);
  const [draft, setDraft] = useState("");
  const [cited, setCited] = useState<Citation | null>(null);
  const trigger = useRef<HTMLElement | null>(null);
  const selectId = useId();

  const [baseline, setBaseline] = useState(0);
  const history = messages.data ?? [];
  // The server stores every finished turn, failed ones included. Once the refetched history has
  // grown past what it held when the question was asked, that stored turn is the record: stop
  // echoing it locally. Only a turn that never reached the store keeps its local partial text.
  const steps = asking.stages.map((stage) => stageLabel(stage).replace(/…$/, ""));
  const settled = asking.question !== null && !asking.busy && history.length >= baseline + 2;

  const examples = EXAMPLES[workspace.data?.profile ?? ""] ?? [];
  const cite = (citation: Citation, from: HTMLElement) => {
    trigger.current = from;
    setCited(citation);
  };

  return (
    <div className="mx-auto flex w-full max-w-[760px] flex-col gap-xl px-lg py-xxl sm:px-xl">
      <div className="flex flex-col gap-md sm:flex-row sm:items-end sm:justify-between">
        <h1 className="font-display text-5xl leading-none font-bold tracking-[-1px] text-ink">Chat</h1>
        <div className="flex flex-wrap items-center gap-sm">
          <label htmlFor={selectId} className="sr-only">
            Conversation
          </label>
          <select
            id={selectId}
            value={conversationId}
            onChange={(event) => router.replace(`/w/${workspaceId}/chat/${event.target.value}`)}
            className="h-11 max-w-[220px] rounded-full border border-charcoal bg-surface-card px-lg text-sm text-ink outline-none focus-visible:ring-3 focus-visible:ring-ring"
          >
            {(conversations.data ?? []).map((c) => (
              <option key={c.id} value={c.id}>
                {c.title}
              </option>
            ))}
          </select>
          <Button
            variant="outline"
            busy={create.isPending}
            disabled={!online}
            onClick={() =>
              create.mutate(undefined, { onSuccess: (c) => router.replace(`/w/${workspaceId}/chat/${c.id}`) })
            }
          >
            New conversation
          </Button>
        </div>
      </div>

      <p data-testid="answer-status" aria-live="polite" className="sr-only">
        {asking.announcement}
      </p>

      <section aria-label="Conversation" className="flex flex-col gap-xl">
        {messages.isPending ? (
          <Skeleton className="h-32" />
        ) : messages.isError ? (
          <p role="alert" className="text-base text-badge-error">The conversation could not be loaded.</p>
        ) : null}
        {history.map((message) =>
          message.role === "user" ? (
            <Question key={message.id} text={message.content} />
          ) : (
            <div key={message.id} className="flex flex-col gap-sm">
              {/* The latest streamed answer keeps its folded thought line once it is stored. */}
              {message.id === asking.final?.id && steps.length > 0 ? (
                <Thinking label="" steps={steps} working={false} />
              ) : null}
              <Answer
                message={message}
                onCite={cite}
                onRate={(rating) => feedback.mutate({ messageId: message.id, rating })}
              />
            </div>
          ),
        )}
        {asking.question && !settled ? (
          <>
            <Question text={asking.question} />
            {asking.busy || asking.final ? (
              <Thinking label={stageLabel(asking.stage)} steps={steps} working={asking.busy} />
            ) : null}
            {asking.final ? (
              <Answer message={asking.final} onCite={cite} />
            ) : (
              <div className="flex flex-col gap-md" aria-busy={asking.busy}>
                {asking.partial ? <AnswerText text={asking.partial} citations={[]} onCite={cite} /> : null}
                {asking.failure ? (
                  <div role="alert" className="flex flex-col gap-xs rounded-md border border-badge-error bg-surface-error p-lg text-sm text-badge-error">
                    <span className="flex items-center gap-xs font-semibold">
                      <CircleAlert aria-hidden="true" className="size-4" />
                      Interrupted
                    </span>
                    <span>{asking.failure.message}</span>
                    {asking.failure.correlationId ? (
                      <span className="text-charcoal">
                        Reference <code className="font-mono text-[11px]">{asking.failure.correlationId}</code>
                      </span>
                    ) : null}
                  </div>
                ) : null}
              </div>
            )}
          </>
        ) : null}
        {history.length === 0 && !asking.question && examples.length > 0 ? (
          <div className="flex flex-col gap-sm">
            <p className="text-sm text-charcoal">
              Examples from the demo documents
            </p>
            {/* Plain buttons, not a radio group: each one fills the composer, none is "selected". */}
            <div role="group" aria-label="Example questions" className="flex flex-wrap gap-sm">
              {examples.map((question) => (
                <button
                  key={question}
                  type="button"
                  onClick={() => setDraft(question)}
                  className="min-h-10 rounded-full border border-hairline bg-surface-card px-lg py-sm text-left text-sm font-semibold text-ink outline-none hover:bg-surface-bone focus-visible:ring-3 focus-visible:ring-ring lg:min-h-9"
                >
                  {question}
                </button>
              ))}
            </div>
          </div>
        ) : null}
      </section>

      <Composer
        value={draft}
        onChange={setDraft}
        busy={asking.busy}
        online={online}
        onSubmit={async () => {
          // The draft stays until an answer arrives, so a failed ask can be retried as typed.
          setBaseline(history.length);
          if ((await asking.ask(draft.trim())) === "answered") setDraft("");
        }}
      />
      <SourceDrawer
        workspaceId={workspaceId}
        citation={cited}
        returnFocus={trigger}
        onClose={() => setCited(null)}
      />
    </div>
  );
}
