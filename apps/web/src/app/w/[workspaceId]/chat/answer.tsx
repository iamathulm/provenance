"use client";

import { CircleAlert, ShieldAlert, ThumbsDown, ThumbsUp } from "lucide-react";

import { Button } from "@/components/ui/button";
import { CodeBlock } from "@/components/ui/code-block";
import { splitCitations, type Citation, type Message } from "@/lib/chat";

export type CiteHandler = (citation: Citation, trigger: HTMLElement) => void;

function Chip({ citation, onCite }: { citation: Citation; onCite: CiteHandler }) {
  return (
    <button
      type="button"
      onClick={(event) => onCite(citation, event.currentTarget)}
      title={`${citation.title} · ${citation.location}`}
      className="mx-xxs inline-block max-w-[32ch] truncate rounded-full border border-hairline bg-canvas px-sm py-xxs align-bottom font-mono text-[11px] leading-normal text-charcoal outline-none hover:border-hairline-strong hover:text-ink focus-visible:ring-3 focus-visible:ring-ring"
    >
      {citation.title} · {citation.location}
    </button>
  );
}

/** Answer prose (≤ 760px, body-lg) with inline citation chips. */
export function AnswerText({ text, citations, onCite }: { text: string; citations: Citation[]; onCite: CiteHandler }) {
  return (
    <p className="text-lg leading-[1.56] whitespace-pre-wrap text-body">
      {splitCitations(text, citations).map((part, index) =>
        typeof part === "string" ? part : <Chip key={`${part.id}-${index}`} citation={part} onCite={onCite} />,
      )}
    </p>
  );
}

function Status({ message }: { message: Message }) {
  if (message.status === "abstained") {
    return (
      <span className="inline-flex items-center gap-xs self-start rounded-full border border-badge-warning bg-surface-warning px-[10px] py-xs text-xs text-badge-warning">
        <CircleAlert aria-hidden="true" className="size-3.5" />
        Not enough evidence
      </span>
    );
  }
  if (message.status === "blocked") {
    return (
      <span className="inline-flex items-center gap-xs self-start rounded-full border border-badge-error bg-surface-error px-[10px] py-xs text-xs text-badge-error">
        <ShieldAlert aria-hidden="true" className="size-3.5" />
        Blocked by a guardrail
      </span>
    );
  }
  if (message.status === "error") {
    return (
      <span className="inline-flex items-center gap-xs self-start rounded-full border border-badge-error bg-surface-error px-[10px] py-xs text-xs text-badge-error">
        <CircleAlert aria-hidden="true" className="size-3.5" />
        Interrupted
      </span>
    );
  }
  return null;
}

type AnswerProps = {
  message: Message;
  onCite: CiteHandler;
  onRate?: (rating: "up" | "down") => void;
};

export function Answer({ message, onCite, onRate }: AnswerProps) {
  return (
    <article aria-label="Answer" className="flex flex-col gap-lg pb-lg">
      <Status message={message} />
      <AnswerText text={message.content} citations={message.citations} onCite={onCite} />
      {message.status === "error" && message.correlation_id ? (
        <p className="text-sm text-charcoal">
          Reference <code className="font-mono text-[11px]">{message.correlation_id}</code>
        </p>
      ) : null}
      {message.notices.length > 0 ? (
        <ul className="flex flex-col gap-xs text-sm text-charcoal">
          {message.notices.map((notice) => (
            <li key={notice}>{notice}</li>
          ))}
        </ul>
      ) : null}
      {message.guardrails.length > 0 ? (
        <ul aria-label="Safety checks" className="flex flex-col gap-xs text-sm text-charcoal">
          {[...new Set(message.guardrails.map((g) => g.detail))].map((detail) => (
            <li key={detail} className="flex items-start gap-xs">
              <ShieldAlert aria-hidden="true" className="mt-xxs size-3.5 shrink-0" />
              {detail}
            </li>
          ))}
        </ul>
      ) : null}
      {message.sql ? <CodeBlock label="Generated SQL">{message.sql}</CodeBlock> : null}
      <div className="flex flex-wrap items-center gap-sm pt-md">
        {onRate && message.status !== "error" ? (
          <>
            <Button variant="ghost" aria-pressed={message.feedback === "up"} onClick={() => onRate("up")}>
              <ThumbsUp aria-hidden="true" />
              Helpful
            </Button>
            <Button variant="ghost" aria-pressed={message.feedback === "down"} onClick={() => onRate("down")}>
              <ThumbsDown aria-hidden="true" />
              Not helpful
            </Button>
          </>
        ) : null}
        {message.ttft_ms !== null || message.latency_ms !== null ? (
          <span className="ml-auto flex gap-md font-mono text-[11px] text-charcoal">
            {message.ttft_ms !== null ? (
              <span title="Time to first text">
                first <span>{Math.round(message.ttft_ms)} ms</span>
              </span>
            ) : null}
            {message.latency_ms !== null ? (
              <span title="Total time">
                total <span>{Math.round(message.latency_ms)} ms</span>
              </span>
            ) : null}
          </span>
        ) : null}
      </div>
    </article>
  );
}
