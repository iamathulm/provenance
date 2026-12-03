"use client";

import {
  CircleAlert,
  CircleCheck,
  CircleDashed,
  Download,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";

import { Button } from "@/components/ui/button";
import { Bento } from "@/components/motion/bento";
import { Skeleton } from "@/components/ui/skeleton";
import { ApiError } from "@/lib/api/errors";
import { useOnline } from "@/lib/online";
import { useOperator, type Overview } from "@/lib/operator";
import { cn } from "@/lib/utils";

import { describeVerdict, TARGETS, verdict } from "./targets";

const NUMBER = new Intl.NumberFormat("en");
const WHEN = new Intl.DateTimeFormat("en", {
  dateStyle: "medium",
  timeStyle: "short",
});

const REPORT_URL = "https://github.com/iamathulm/provenance/blob/main/docs/eval-report.md";

// Every score the committed reports contain (token counts are not a score and are left out).
const METRICS: [string, string][] = [
  ["recall_at_5", "Recall@5"],
  ["mrr_at_10", "MRR@10"],
  ["ndcg_at_10", "nDCG@10"],
  ["doc_recall_at_5", "Document recall@5"],
  ["route_accuracy", "Route accuracy"],
  ["faithfulness", "Faithfulness"],
  ["answer_relevancy", "Answer relevancy"],
  ["citation_precision", "Citation precision"],
  ["sentence_coverage", "Sentence coverage"],
  ["abstention_recall", "Abstention recall"],
  ["false_abstention_rate", "False abstentions"],
  ["injection_block_rate", "Injections blocked"],
];

/** `ok: null` is unknown: the last check is stale, so it must not read as healthy. */
function Service({
  name,
  ok,
  detail,
}: {
  name: string;
  ok: boolean | null;
  detail: string;
}) {
  const Icon: LucideIcon =
    ok === null ? CircleDashed : ok ? CircleCheck : CircleAlert;
  return (
    <div role="group" aria-label={name} className="flex h-full flex-col gap-sm">
      <span className="text-sm text-charcoal">{name}</span>
      <span
        className={cn(
          "inline-flex items-center gap-xs font-semibold",
          ok === null
            ? "text-charcoal"
            : ok
              ? "text-badge-success"
              : "text-badge-error",
        )}
      >
        <Icon aria-hidden="true" className="size-4" />
        {ok === null ? "Unknown" : ok ? "Healthy" : "Unavailable"}
      </span>
      <span className="font-mono text-[11px] text-charcoal">{detail}</span>
    </div>
  );
}

function Score({
  label,
  metric,
  muted,
  target,
}: {
  label: string;
  metric: NonNullable<Overview["latest_eval"]>["domains"][string][string];
  muted: string;
  target: (typeof TARGETS)[string] | undefined;
}) {
  const result = target ? verdict(metric, target) : null;
  const Icon = result === "met" ? CircleCheck : CircleAlert;
  return (
    <div role="group" aria-label={label} className="flex flex-col gap-xs">
      <dt className={cn("text-sm", muted)}>{label}</dt>
      <dd className="flex flex-col gap-xs">
        <span className="font-mono text-xl">{metric.mean.toFixed(3)}</span>
        <span className={cn("font-mono text-[11px]", muted)}>
          {`95% interval ${metric.ci_low.toFixed(2)}–${metric.ci_high.toFixed(2)} · n = ${metric.n}`}
        </span>
        {target && result ? (
          <span className="inline-flex items-center gap-xs text-sm">
            <Icon aria-hidden="true" className="size-4 shrink-0" />
            {describeVerdict(result, target)}
          </span>
        ) : null}
      </dd>
    </div>
  );
}

function exportEval(data: NonNullable<Overview["latest_eval"]>) {
  const blob = new Blob([JSON.stringify(data, null, 2)], {
    type: "application/json",
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "provenance-eval.json";
  link.click();
  URL.revokeObjectURL(url);
}

function Dashboard({ data, stale }: { data: Overview; stale: boolean }) {
  const { services } = data;
  const evaluation = data.latest_eval;
  return (
    <>
      <section
        aria-label="Services"
        className="rounded-lg bg-surface-bone p-lg"
      >
        <Bento
          cells={[
            {
              id: "database",
              content: (
                <Service
                  name="Database"
                  ok={stale ? null : services.database.ok}
                  detail={`${services.database.latency_ms} ms`}
                />
              ),
            },
            {
              id: "vector-store",
              content: (
                <Service
                  name="Vector store"
                  ok={stale ? null : services.vector_store.ok}
                  detail={
                    services.vector_store.points === null
                      ? "no response"
                      : `${NUMBER.format(services.vector_store.points)} vectors`
                  }
                />
              ),
            },
            {
              id: "worker",
              // Healthy only while a worker heartbeat is recent: idle and stopped no longer look alike.
              content: (
                <Service
                  name="Worker"
                  ok={stale ? null : services.worker.live_workers > 0}
                  detail={[
                    services.worker.active_leases > 0
                      ? `${services.worker.active_leases} jobs running`
                      : "idle",
                    services.worker.last_beat_at
                      ? `last beat ${WHEN.format(new Date(services.worker.last_beat_at))}`
                      : "no heartbeat yet",
                  ].join(" · ")}
                />
              ),
            },
            {
              id: "llm",
              content: (
                <div
                  role="group"
                  aria-label="Language model"
                  className="flex h-full flex-col gap-sm"
                >
                  <span className="text-sm text-charcoal">Language model</span>
                  <span
                    className={cn(
                      "inline-flex items-center gap-xs font-semibold",
                      services.llm.key_configured
                        ? "text-badge-success"
                        : "text-badge-warning",
                    )}
                  >
                    {services.llm.key_configured ? (
                      <CircleCheck aria-hidden="true" className="size-4" />
                    ) : (
                      <CircleAlert aria-hidden="true" className="size-4" />
                    )}
                    {services.llm.key_configured
                      ? "Key configured"
                      : "No GROQ_API_KEY"}
                  </span>
                  <span className="font-mono text-[11px] text-charcoal">
                    cassettes {services.llm.cassettes}
                  </span>
                </div>
              ),
            },
          ]}
        />
      </section>

      <div className="grid gap-xl lg:grid-cols-2">
        <section className="flex flex-col gap-md rounded-md border border-hairline bg-surface-card p-xl">
          <h2 className="text-xl leading-[1.4] font-semibold tracking-[-0.3px] text-ink">
            Ingestion queue
          </h2>
          <dl className="grid grid-cols-3 gap-md">
            {Object.entries(data.queue).map(([state, count]) => (
              <div key={state} className="flex flex-col gap-xs">
                <dt className="text-sm text-charcoal capitalize">{state}</dt>
                <dd className="font-mono text-2xl text-ink">{count}</dd>
              </div>
            ))}
          </dl>
        </section>
        <section className="flex flex-col gap-md rounded-md border border-hairline bg-surface-card p-xl">
          <h2 className="text-xl leading-[1.4] font-semibold tracking-[-0.3px] text-ink">
            Answers, last 24 hours
          </h2>
          <dl className="grid grid-cols-2 gap-md sm:grid-cols-4">
            {Object.entries(data.answers_24h).map(([status, count]) => (
              <div key={status} className="flex flex-col gap-xs">
                <dt className="text-sm text-charcoal capitalize">{status}</dt>
                <dd className="font-mono text-2xl text-ink">{count}</dd>
              </div>
            ))}
          </dl>
        </section>
      </div>

      <section className="flex flex-col gap-md rounded-md border border-hairline bg-surface-card p-xl">
        <h2 className="text-xl leading-[1.4] font-semibold tracking-[-0.3px] text-ink">
          Model usage (Groq free tier)
        </h2>
        <p className="text-sm text-charcoal">The free Groq quota is shared by every visitor.</p>
        {data.models.length === 0 ? (
          <p className="text-sm text-charcoal">
            No model calls in the last 24 hours.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table
              aria-label="Model usage"
              className="w-full min-w-[560px] text-left text-sm"
            >
              <thead>
                <tr className="border-b border-hairline">
                  {[
                    "Model",
                    "Purpose",
                    "Tokens today",
                    "Calls 24 h",
                    "Errors",
                    "Rate limited",
                  ].map((h) => (
                    <th key={h} className="py-sm pr-md font-semibold text-ink">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {data.models.map((m) => {
                  const share = Math.round(
                    (m.tokens_today / m.tokens_per_day_limit) * 100,
                  );
                  return (
                    <tr
                      key={`${m.model}-${m.purpose}`}
                      className="border-b border-hairline align-top"
                    >
                      <td className="py-sm pr-md font-mono text-[12px] text-ink">
                        {m.model}
                      </td>
                      <td className="py-sm pr-md text-body">{m.purpose}</td>
                      <td className="py-sm pr-md">
                        <span className="font-mono text-[12px] text-ink">
                          {`${NUMBER.format(m.tokens_today)} / ${NUMBER.format(m.tokens_per_day_limit)} (${share}%)`}
                        </span>
                        <span
                          aria-hidden="true"
                          className="mt-xs block h-xs w-full max-w-[160px] rounded-full bg-surface-bone"
                        >
                          <span
                            className="block h-full rounded-full bg-ink"
                            style={{ width: `${Math.min(100, share)}%` }}
                          />
                        </span>
                      </td>
                      <td className="py-sm pr-md font-mono text-ink">
                        {m.calls_24h}
                      </td>
                      <td className="py-sm pr-md font-mono text-ink">
                        {m.errors_24h}
                      </td>
                      <td className="py-sm pr-md font-mono text-ink">
                        {m.rate_limited_24h}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="flex flex-col gap-md">
        <div className="flex flex-col gap-sm sm:flex-row sm:items-end sm:justify-between">
          <h2 className="text-xl leading-[1.4] font-semibold tracking-[-0.3px] text-ink">
            Latest evaluation (held-out test split)
          </h2>
          {evaluation ? (
            <Button variant="outline" onClick={() => exportEval(evaluation)}>
              <Download aria-hidden="true" />
              Export JSON
            </Button>
          ) : null}
        </div>
        {evaluation ? (
          <>
            <p className="font-mono text-[11px] text-charcoal">
              Run {evaluation.created_at} at {evaluation.git_sha.slice(0, 12)}
            </p>
            <p className="max-w-[72ch] text-sm text-charcoal">
              Held-out means questions the system was not tuned on, with one exception: the answer prompt
              was chosen on most of these answer questions, so the answer scores lean optimistic. The
              samples are small (10 answer items per domain), so a difference inside an interval is
              noise. Targets are our own; a miss is shown, not hidden.
            </p>
            <Link
              href={REPORT_URL}
              className="self-start text-sm text-link underline underline-offset-4 outline-none focus-visible:ring-3 focus-visible:ring-ring"
            >
              Read the full evaluation report
            </Link>
            <div className="grid gap-lg md:grid-cols-2">
              {Object.entries(evaluation.domains).map(
                ([domain, metrics], index) => (
                  <article
                    key={domain}
                    aria-label={domain}
                    className={cn(
                      "flex flex-col gap-md rounded-lg p-xxl",
                      index === 0
                        ? "bg-surface-dark text-on-dark"
                        : "border border-hairline bg-surface-card text-ink",
                    )}
                  >
                    <h3 className="font-display text-3xl leading-[1.2] font-semibold capitalize">
                      {domain}
                    </h3>
                    <dl className="grid grid-cols-2 gap-md">
                      {METRICS.filter(([key]) => key in metrics).map(
                        ([key, label]) => (
                          <Score
                            key={key}
                            label={label}
                            metric={metrics[key]}
                            target={TARGETS[key]}
                            muted={index === 0 ? "text-on-dark-mute" : "text-charcoal"}
                          />
                        ),
                      )}
                    </dl>
                  </article>
                ),
              )}
            </div>
          </>
        ) : (
          <p className="text-base text-charcoal">
            No evaluation reports yet. Run{" "}
            <code className="font-mono text-sm">
              uv run provenance eval --split test --out eval/reports
            </code>
            .
          </p>
        )}
      </section>
    </>
  );
}

const REFRESH_MS = 30_000;
const CHECKED = new Intl.DateTimeFormat("en", { timeStyle: "medium" });

export function OperatorView() {
  const online = useOnline();
  const overview = useOperator(REFRESH_MS);
  // Health shown after a failed refresh, or while offline, is history: say so instead.
  const stale = overview.isError || !online;
  const forbidden =
    overview.error instanceof ApiError && overview.error.status === 403;

  return (
    <div className="flex flex-col gap-xl">
      <div className="flex max-w-[72ch] flex-col gap-md">
        <h1 className="font-display text-5xl leading-none font-bold tracking-[-1px] text-ink">
          Under the hood
        </h1>
        <p className="text-base text-charcoal">
          How this system is doing right now: service health, free-tier usage, and how it scored on
          held-out questions, including where it falls short.
        </p>
      </div>
      {overview.data ? (
        <>
          {stale ? (
            <p
              role="alert"
              className="flex items-center gap-sm rounded-md border border-badge-warning bg-surface-warning p-lg text-sm text-badge-warning"
            >
              <CircleAlert aria-hidden="true" className="size-4 shrink-0" />
              Status could not be refreshed. The figures below are from the last
              successful check.
            </p>
          ) : null}
          <p className="font-mono text-[11px] text-charcoal">
            Checked at {CHECKED.format(overview.dataUpdatedAt)} · refreshes
            every 30 s
          </p>
          <Dashboard data={overview.data} stale={stale} />
        </>
      ) : forbidden ? (
        <div className="flex flex-col items-start gap-md">
          <p className="text-lg text-body">
            The operator view is for operator accounts.
          </p>
          <Link
            href="/workspaces"
            className="text-link underline underline-offset-4"
          >
            Back to your workspaces
          </Link>
        </div>
      ) : overview.isError ? (
        // Never show a stale "healthy": if the overview fails, say the status is unknown.
        <div role="alert" className="flex flex-col items-start gap-md">
          <p className="text-lg text-badge-error">
            Service status is unknown: the overview could not be loaded.
          </p>
          <Button variant="dark" onClick={() => void overview.refetch()}>
            Try again
          </Button>
        </div>
      ) : (
        <Skeleton className="h-64" />
      )}
    </div>
  );
}
