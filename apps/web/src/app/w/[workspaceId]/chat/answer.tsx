"use client";

import { CircleAlert, ShieldAlert, ThumbsDown, ThumbsUp } from "lucide-react";
import { useId } from "react";

import { Button } from "@/components/ui/button";
import { CodeBlock } from "@/components/ui/code-block";
import { citedOrder, parseAnswer, type AnswerBlock } from "@/lib/answer-blocks";
import { citationLabel, splitCitations, type Citation, type Message } from "@/lib/chat";
import { cn } from "@/lib/utils";

export type CiteHandler = (citation: Citation, trigger: HTMLElement) => void;

type Numbers = Map<string, number>;

/** Each source cited in the text gets a number, in the order the text first uses it. */
function sourceNumbers(text: string, citations: Citation[]): Numbers {
  const known = new Set(citations.map((c) => c.id));
  return new Map(citedOrder(text).filter((id) => known.has(id)).map((id, index) => [id, index + 1]));
}

type ChipProps = { citation: Citation; number: number; onCite: CiteHandler; tight: boolean };

/** `tight`: punctuation follows, so the chip sits against it instead of leaving a gap. */
function Chip({ citation, number, onCite, tight }: ChipProps) {
  const label = citationLabel(citation);
  return (
    <button
      type="button"
      onClick={(event) => onCite(citation, event.currentTarget)}
      title={label}
      aria-label={`Source ${number}: ${label}`}
      className={cn(
        "ml-xxs inline-flex h-6 min-w-6 items-center justify-center rounded-full border border-hairline bg-canvas px-xs align-baseline font-mono text-[11px] leading-none text-charcoal outline-none hover:border-hairline-strong hover:text-ink focus-visible:ring-3 focus-visible:ring-ring",
        tight ? "mr-0" : "mr-xxs",
      )}
    >
      {number}
    </button>
  );
}

type InlineProps = { text: string; citations: Citation[]; numbers: Numbers; onCite: CiteHandler };

function Cited({ text, citations, numbers, onCite }: InlineProps) {
  const parts = splitCitations(text, citations);
  return (
    <>
      {parts.map((part, index) => {
        if (typeof part === "string") return part;
        const next = parts[index + 1];
        return (
          <Chip
            key={`${part.id}-${index}`}
            citation={part}
            number={numbers.get(part.id) ?? 0}
            onCite={onCite}
            tight={typeof next === "string" && /^[.,;:!?)]/.test(next)}
          />
        );
      })}
    </>
  );
}

/** `**bold**` and citation chips inside a line of text. */
function Inline(props: InlineProps) {
  return (
    <>
      {props.text.split(/(\*\*[^*]+\*\*)/g).map((part, index) =>
        part.length > 4 && part.startsWith("**") && part.endsWith("**") ? (
          <strong key={index} className="font-semibold text-ink">
            <Cited {...props} text={part.slice(2, -2)} />
          </strong>
        ) : (
          <Cited key={index} {...props} text={part} />
        ),
      )}
    </>
  );
}

function Block({ block, ...inline }: { block: AnswerBlock } & Omit<InlineProps, "text">) {
  if (block.type === "paragraph") {
    return (
      <p>
        <Inline {...inline} text={block.text} />
      </p>
    );
  }
  if (block.type === "list") {
    const List = block.ordered ? "ol" : "ul";
    return (
      <List className={cn("flex flex-col gap-xs pl-xl", block.ordered ? "list-decimal" : "list-disc")}>
        {block.items.map((item, index) => (
          <li key={index}>
            <Inline {...inline} text={item} />
          </li>
        ))}
      </List>
    );
  }
  return (
    <div
      role="region"
      tabIndex={0}
      aria-label="Answer table"
      className="overflow-x-auto rounded-md border border-hairline outline-none focus-visible:ring-3 focus-visible:ring-ring"
    >
      <table className="w-full min-w-[420px] border-collapse text-left text-base">
        <thead>
          <tr className="border-b border-hairline bg-surface-bone">
            {block.header.map((cell, index) => (
              <th key={index} scope="col" className="p-md text-sm font-semibold text-ink">
                <Inline {...inline} text={cell} />
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {block.rows.map((row, index) => (
            <tr key={index} className="border-b border-hairline last:border-b-0">
              {row.map((cell, column) => (
                <td key={column} className="p-md align-top">
                  <Inline {...inline} text={cell} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Answer text (≤ 760px, body-lg): prose, lists and tables, with numbered citation chips. */
export function AnswerText({ text, citations, onCite }: { text: string; citations: Citation[]; onCite: CiteHandler }) {
  const numbers = sourceNumbers(text, citations);
  return (
    <div className="flex flex-col gap-md text-lg leading-[1.56] text-body">
      {parseAnswer(text).map((block, index) => (
        <Block key={index} block={block} citations={citations} numbers={numbers} onCite={onCite} />
      ))}
    </div>
  );
}

function SourceList({ text, citations, onCite }: { text: string; citations: Citation[]; onCite: CiteHandler }) {
  const heading = useId();
  const numbers = sourceNumbers(text, citations);
  const cited = citations.filter((c) => numbers.has(c.id)).sort((a, b) => (numbers.get(a.id) ?? 0) - (numbers.get(b.id) ?? 0));
  if (cited.length === 0) return null;
  return (
    <div className="flex flex-col gap-xs">
      <p id={heading} className="text-xs font-semibold text-charcoal">
        Sources
      </p>
      <ol aria-labelledby={heading} className="flex flex-col gap-xs">
        {cited.map((citation) => (
          <li key={citation.id}>
            <button
              type="button"
              onClick={(event) => onCite(citation, event.currentTarget)}
              aria-label={`Open source ${numbers.get(citation.id)}, ${citationLabel(citation)}`}
              className="flex min-h-6 items-baseline gap-sm text-left text-sm text-charcoal outline-none hover:text-ink focus-visible:ring-3 focus-visible:ring-ring"
            >
              <span aria-hidden="true" className="min-w-5 font-mono text-[11px]">{numbers.get(citation.id)}</span>
              <span className="underline-offset-4 hover:underline">
                {citationLabel(citation)}
              </span>
            </button>
          </li>
        ))}
      </ol>
    </div>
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
      <SourceList text={message.content} citations={message.citations} onCite={onCite} />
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
