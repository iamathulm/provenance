"use client";

import { ChevronDown, Search, TriangleAlert } from "lucide-react";
import { useId, useRef, useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import { CodeBlock } from "@/components/ui/code-block";
import { Input } from "@/components/ui/input";
import { Pills } from "@/components/ui/pills";
import { Tag } from "@/components/ui/tag";
import { ApiError } from "@/lib/api/errors";
import type { Citation } from "@/lib/chat";
import { statusOf, useDocuments } from "@/lib/documents";
import { useOnline } from "@/lib/online";
import { MODES, useSearch, type Hit, type SearchMode, type SearchResult } from "@/lib/search";

import { SourceDrawer } from "../chat/source-drawer";

function fixed(value: number | null | undefined): string {
  return value === null || value === undefined ? "–" : value.toFixed(4);
}

function rank(value: number | null | undefined): string {
  return value === null || value === undefined ? "–" : `#${value}`;
}

function scoresText(hit: Hit): string {
  const s = hit.scores;
  return [
    `dense    ${fixed(s.dense_score)}  ${rank(s.dense_rank)}`,
    `sparse   ${fixed(s.sparse_score)}  ${rank(s.sparse_rank)}`,
    `fused    ${fixed(s.fused_score)}`,
    `rerank   ${fixed(s.rerank_score)}`,
  ].join("\n");
}

function routeText(result: SearchResult): string {
  const timings = Object.entries(result.timings_ms).map(([stage, ms]) => `${stage.padEnd(8)} ${ms.toFixed(1)} ms`);
  return [
    `mode     ${result.mode}`,
    `rerank   ${result.rerank_mode}`,
    `route    ${result.route.kind}`,
    ...result.route.reasons.map((reason) => `         ${reason}`),
    ...(result.degraded.length ? [`degraded ${result.degraded.join(", ")}`] : []),
    "",
    ...timings,
  ].join("\n");
}

/** A hit opened in the source drawer reads like a citation of that passage. */
function asCitation(hit: Hit): Citation {
  return {
    id: `R${hit.rank}`,
    kind: "chunk",
    document_id: hit.document_id,
    version_id: hit.version_id,
    chunk_id: hit.chunk_id,
    title: hit.document_title,
    location: hit.anchor.label,
    excerpt: hit.text,
    support: hit.scores.rerank_score ?? hit.scores.fused_score,
    sheet: hit.anchor.sheet,
    rows: [],
  };
}

function HitCard({ hit, result, onOpen }: { hit: Hit; result: SearchResult; onOpen: (hit: Hit, from: HTMLElement) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <li
      aria-label={`${hit.rank}. ${hit.filename}`}
      className="flex flex-col gap-md rounded-md border border-hairline bg-surface-card p-lg"
    >
      <div className="flex flex-wrap items-baseline gap-sm">
        <span className="font-mono text-sm text-charcoal">#{hit.rank}</span>
        <h2 className="min-w-0 text-xl leading-[1.4] font-semibold tracking-[-0.3px] break-all text-ink">{hit.filename}</h2>
        <Tag>{hit.anchor.label}</Tag>
      </div>
      <p className="line-clamp-6 text-base leading-[1.5] break-words text-body">{hit.text}</p>
      <div className="flex flex-wrap gap-sm">
        <Button variant="ghost" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
          <ChevronDown aria-hidden="true" className={open ? "rotate-180 transition-transform duration-150" : "transition-transform duration-150"} />
          {open ? "Hide diagnostics" : "Show diagnostics"}
        </Button>
        <Button variant="ghost" onClick={(event) => onOpen(hit, event.currentTarget)}>
          Open source
        </Button>
      </div>
      {open ? (
        <CodeBlock
          label="Ranking diagnostics"
          tabs={[
            { id: "scores", label: "Scores", content: scoresText(hit) },
            { id: "route", label: "Route", content: routeText(result) },
          ]}
        />
      ) : null}
    </li>
  );
}

export function SearchExplorer({ workspaceId }: { workspaceId: string }) {
  const online = useOnline();
  const search = useSearch(workspaceId);
  const documents = useDocuments(workspaceId);
  const [query, setQuery] = useState("");
  const [mode, setMode] = useState<NonNullable<SearchMode>>("hybrid_rerank");
  const [selected, setSelected] = useState<string[]>([]);
  const [opened, setOpened] = useState<Citation | null>(null);
  const trigger = useRef<HTMLElement | null>(null);
  const queryId = useId();
  const ready = (documents.data ?? []).filter((d) => statusOf(d) === "ready");
  const result = search.data;

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!query.trim() || !online) return;
    search.mutate({ query: query.trim(), mode, document_ids: selected });
  }

  return (
    <div className="flex flex-col gap-xl">
      <h1 className="font-display text-5xl leading-none font-bold tracking-[-1px] text-ink">Search Explorer</h1>
      <form onSubmit={submit} className="flex flex-col gap-lg">
        <div className="flex flex-col gap-md sm:flex-row">
          <label htmlFor={queryId} className="sr-only">
            Query
          </label>
          <div className="relative flex-1">
            <Search aria-hidden="true" className="pointer-events-none absolute top-1/2 left-lg size-4 -translate-y-1/2 text-charcoal" />
            <Input id={queryId} type="search" value={query} onChange={(e) => setQuery(e.target.value)} className="pl-xxl" maxLength={500} />
          </div>
          <Button type="submit" variant="dark" busy={search.isPending} disabled={!online || !query.trim()}>
            Search
          </Button>
        </div>
        <Pills label="Search mode" options={MODES} value={mode} onChange={setMode} />
        {ready.length > 0 ? (
          <fieldset className="flex flex-col gap-sm">
            <legend className="mb-sm text-sm font-semibold text-ink">Limit to documents (optional)</legend>
            <div className="flex flex-wrap gap-sm">
              {ready.map((d) => (
                <label key={d.id} className="inline-flex min-h-10 cursor-pointer items-center gap-sm rounded-full border border-hairline bg-surface-card px-lg text-sm text-ink has-[:checked]:border-surface-dark has-[:checked]:bg-surface-dark has-[:checked]:text-on-dark has-[:focus-visible]:ring-3 has-[:focus-visible]:ring-ring">
                  <input
                    type="checkbox"
                    className="sr-only"
                    checked={selected.includes(d.id)}
                    onChange={(e) => setSelected((s) => (e.target.checked ? [...s, d.id] : s.filter((id) => id !== d.id)))}
                  />
                  {d.filename}
                </label>
              ))}
            </div>
          </fieldset>
        ) : null}
        {!online ? <p className="text-sm text-mute">Search is paused while you&apos;re offline.</p> : null}
      </form>

      {search.isError ? (
        <p role="alert" className="rounded-md border border-badge-error bg-surface-error p-lg text-sm text-badge-error">
          {search.error instanceof ApiError ? search.error.message : "The search failed. Try again."}
        </p>
      ) : null}

      {result ? (
        <section aria-label="Results" className="flex flex-col gap-md">
          {result.rerank_mode === "rrf_fallback" ? (
            <p role="status" className="flex items-center gap-sm rounded-md border border-badge-warning bg-surface-warning p-lg text-sm text-badge-warning">
              <TriangleAlert aria-hidden="true" className="size-4 shrink-0" />
              Reranker unavailable — results in RRF order (dense and keyword ranks fused).
            </p>
          ) : null}
          {result.hits.length === 0 ? (
            <p className="text-base text-charcoal">No passages matched. Try other words or switch to Keyword mode.</p>
          ) : (
            <ol className="flex flex-col gap-md">
              {result.hits.map((hit) => (
                <HitCard
                  key={hit.chunk_id}
                  hit={hit}
                  result={result}
                  onOpen={(h, from) => {
                    trigger.current = from;
                    setOpened(asCitation(h));
                  }}
                />
              ))}
            </ol>
          )}
        </section>
      ) : !search.isPending ? (
        <p className="max-w-[60ch] text-base text-charcoal">
          See exactly what retrieval returns for a query: each passage&apos;s dense, keyword, fused and rerank
          scores, and whether the reranker ran or fell back to RRF order.
        </p>
      ) : null}

      <SourceDrawer workspaceId={workspaceId} citation={opened} returnFocus={trigger} onClose={() => setOpened(null)} />
    </div>
  );
}
