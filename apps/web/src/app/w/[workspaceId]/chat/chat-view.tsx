"use client";

import { CircleAlert, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  stageLabel,
  useAsk,
  useConversations,
  useCreateConversation,
  useDeleteConversation,
  useFeedback,
  useMessages,
  type Citation,
} from "@/lib/chat";
import { useOnline } from "@/lib/online";
import { useMe } from "@/lib/session";
import { useWorkspace } from "@/lib/workspaces";

import { Answer, AnswerText } from "./answer";
import { Thinking } from "@/components/motion/thinking";

import { Composer } from "./composer";
import { DeleteConversationDialog } from "./delete-conversation-dialog";
import { SourceDrawer } from "./source-drawer";
import { TOUR } from "./tour";

function seconds(message: { latency_ms: number | null }): number | undefined {
  return message.latency_ms === null ? undefined : message.latency_ms / 1000;
}

function Question({ text }: { text: string }) {
  return (
    <p className="self-end rounded-lg border border-hairline-strong bg-surface-card px-lg py-md text-base text-ink sm:max-w-[80%]">
      {text}
    </p>
  );
}

export function ChatView({ workspaceId, conversationId }: { workspaceId: string; conversationId: string }) {
  const router = useRouter();
  const online = useOnline();
  const workspace = useWorkspace(workspaceId);
  const me = useMe();
  const conversations = useConversations(workspaceId);
  const create = useCreateConversation(workspaceId);
  const remove = useDeleteConversation(workspaceId);
  const [deleting, setDeleting] = useState(false);
  const messages = useMessages(workspaceId, conversationId);
  const feedback = useFeedback(workspaceId, conversationId);
  const asking = useAsk(workspaceId, conversationId);
  const [draft, setDraft] = useState("");
  const [cited, setCited] = useState<Citation | null>(null);
  const trigger = useRef<HTMLElement | null>(null);
  const composer = useRef<HTMLTextAreaElement>(null);
  const selectId = useId();

  const [baseline, setBaseline] = useState(0);
  const history = messages.data ?? [];
  // The server stores every finished turn, failed ones included. Once the refetched history has
  // grown past what it held when the question was asked, that stored turn is the record: stop
  // echoing it locally. Only a turn that never reached the store keeps its local partial text.
  const steps = asking.stages.map((stage) => stageLabel(stage).replace(/…$/, ""));
  const settled = asking.question !== null && !asking.busy && history.length >= baseline + 2;

  // The questions are about the demo documents, which only the demo accounts can read.
  const tour = me.data?.is_demo ? (TOUR[workspace.data?.profile ?? ""] ?? []) : [];
  const empty = workspace.data?.document_count === 0 && messages.isSuccess && history.length === 0 && !asking.question;
  const open = conversations.data?.find((c) => c.id === conversationId);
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
          {open ? (
            <Button
              variant="icon"
              aria-label={`Delete conversation ${open.title}`}
              title="Delete conversation"
              disabled={!online || asking.busy}
              onClick={() => setDeleting(true)}
            >
              <Trash2 aria-hidden="true" />
            </Button>
          ) : null}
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

      <section aria-label="Conversation" className="flex flex-col gap-xxxl">
        {messages.isPending ? (
          <Skeleton className="h-32" />
        ) : messages.isError ? (
          <p role="alert" className="text-base text-badge-error">The conversation could not be loaded.</p>
        ) : null}
        {empty ? (
          <div className="flex flex-col items-start gap-sm rounded-md border border-hairline bg-surface-card p-lg">
            <p className="text-base text-body">This workspace has no documents yet.</p>
            <Link
              href={`/w/${workspaceId}/documents`}
              className="inline-flex min-h-10 items-center text-sm font-semibold text-link underline underline-offset-4 outline-none focus-visible:ring-3 focus-visible:ring-ring"
            >
              Upload documents
            </Link>
          </div>
        ) : null}
        {history.map((message) =>
          message.role === "user" ? (
            <Question key={message.id} text={message.content} />
          ) : (
            <div key={message.id} className="flex flex-col gap-sm">
              {/* The latest streamed answer keeps its folded thought line once it is stored. */}
              {message.id === asking.final?.id && steps.length > 0 ? (
                <Thinking label="" steps={steps} working={false} seconds={seconds(message)} />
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
              <Thinking
                label={stageLabel(asking.stage)}
                steps={steps}
                working={asking.busy}
                seconds={asking.final ? seconds(asking.final) : undefined}
              />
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
        {tour.length > 0 ? (
          // Open on a fresh conversation; folded away (but one click off) once a question is asked.
          <details open={messages.isSuccess && history.length === 0 && !asking.question} className="group flex flex-col gap-sm">
            <summary className="w-fit cursor-pointer rounded-full border border-hairline bg-surface-card px-lg py-sm text-sm font-semibold text-ink outline-none hover:bg-surface-bone focus-visible:ring-3 focus-visible:ring-ring">
              Try this
            </summary>
            <p className="mt-sm text-sm text-charcoal">
              Questions picked from the demo documents. Click one to put it in the box, then ask.
            </p>
            {/* Plain buttons, not a radio group: each one fills the composer, none is "selected". */}
            <div role="group" aria-label="Try this" className="grid gap-sm sm:grid-cols-2">
              {tour.map((step) => (
                <button
                  key={step.id}
                  type="button"
                  onClick={() => {
                    setDraft(step.question);
                    composer.current?.focus(); // so Enter asks
                  }}
                  className="flex min-h-10 flex-col gap-xs rounded-md border border-hairline bg-surface-card px-lg py-md text-left outline-none hover:bg-surface-bone focus-visible:ring-3 focus-visible:ring-ring"
                >
                  <span className="text-sm font-semibold text-ink">{step.shows}</span>
                  <span className="text-sm text-body">{step.question}</span>
                  <span className="text-xs text-charcoal">{step.expect}</span>
                </button>
              ))}
            </div>
          </details>
        ) : null}
      </section>

      <Composer
        inputRef={composer}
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
      <DeleteConversationDialog
        title={open?.title ?? ""}
        open={deleting}
        online={online}
        busy={remove.isPending}
        error={remove.error}
        onClose={() => {
          setDeleting(false);
          remove.reset();
        }}
        onConfirm={() =>
          remove.mutate(conversationId, {
            onSuccess: () => {
              setDeleting(false);
              router.replace(`/w/${workspaceId}/chat`);
            },
          })
        }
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
