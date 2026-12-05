import { CircleAlert, CircleCheck } from "lucide-react";

import { cn } from "@/lib/utils";

import { shortVerdict, TARGETS, verdict, type EvalMetric } from "./targets";

/** Every score the committed reports contain, grouped into the cards the page shows. */
export const METRIC_GROUPS: { title: string; metrics: [key: string, label: string][] }[] = [
  {
    title: "Retrieval",
    metrics: [
      ["recall_at_5", "Recall@5"],
      ["mrr_at_10", "MRR@10"],
      ["ndcg_at_10", "nDCG@10"],
      ["doc_recall_at_5", "Document recall@5"],
      ["route_accuracy", "Route accuracy"],
    ],
  },
  {
    title: "Answers",
    metrics: [
      ["faithfulness", "Faithfulness"],
      ["answer_relevancy", "Answer relevancy"],
      ["citation_precision", "Citation precision"],
      ["sentence_coverage", "Sentence coverage"],
    ],
  },
  {
    title: "Safety",
    metrics: [
      ["abstention_recall", "Abstention recall"],
      ["false_abstention_rate", "False abstentions"],
      ["injection_block_rate", "Injections blocked"],
    ],
  },
];

const percent = (value: number) => `${Math.min(100, Math.max(0, value * 100))}%`;

/** The 95% interval as a stretch of a 0–1 track, with the mean marked. Decorative: the text says it. */
function RangeBar({ metric }: { metric: EvalMetric }) {
  return (
    <span aria-hidden="true" className="relative block h-xs rounded-full bg-hairline">
      <span
        className="absolute inset-y-0 rounded-full bg-charcoal/50"
        style={{ left: percent(metric.ci_low), width: `max(${percent(metric.ci_high - metric.ci_low)}, 4px)` }}
      />
      <span
        className="absolute top-1/2 size-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-ink"
        style={{ left: percent(metric.mean) }}
      />
    </span>
  );
}

function Score({ label, metric, target }: { label: string; metric: EvalMetric; target: (typeof TARGETS)[string] | undefined }) {
  const result = target ? verdict(metric, target) : null;
  const status = target && result ? shortVerdict(result, target) : null;
  const Icon = result === "met" ? CircleCheck : CircleAlert;
  return (
    <div role="group" aria-label={label} className="flex flex-col gap-xs">
      <dt className="text-sm text-charcoal">{label}</dt>
      <dd className="flex flex-col gap-xs">
        <span className="font-mono text-xl text-ink">{metric.mean.toFixed(3)}</span>
        <RangeBar metric={metric} />
        <span className="font-mono text-[11px] text-charcoal">
          {`${metric.ci_low.toFixed(2)}–${metric.ci_high.toFixed(2)} · n = ${metric.n}`}
        </span>
        {status ? (
          <span
            className={cn(
              "inline-flex items-center gap-xs text-xs font-semibold",
              result === "met" ? "text-badge-success" : result === "below" ? "text-badge-error" : "text-badge-warning",
            )}
          >
            <Icon aria-hidden="true" className="size-3.5 shrink-0" />
            {`${status.label} · ${status.detail}`}
          </span>
        ) : null}
      </dd>
    </div>
  );
}

/** One card of related scores; nothing at all when the report holds none of them. */
export function ScoreGroup({
  title,
  metrics,
  scores,
}: {
  title: string;
  metrics: [key: string, label: string][];
  scores: Record<string, EvalMetric>;
}) {
  const present = metrics.filter(([key]) => key in scores);
  if (present.length === 0) return null;
  return (
    <section aria-label={title} className="flex flex-col gap-lg rounded-md border border-hairline bg-surface-card p-lg">
      <h4 className="text-base font-semibold text-ink">{title}</h4>
      <dl className="grid grid-cols-2 gap-x-lg gap-y-xl lg:grid-cols-1">
        {present.map(([key, label]) => (
          <Score key={key} label={label} metric={scores[key]} target={TARGETS[key]} />
        ))}
      </dl>
    </section>
  );
}
