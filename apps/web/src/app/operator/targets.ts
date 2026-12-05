/**
 * Quality targets the design proposes (docs/eval-report.md): the page compares each held-out
 * score with its target and says so plainly, misses included. They are our own targets, not a
 * standard, so the wording is "our target".
 */
export type EvalMetric = { mean: number; ci_low: number; ci_high: number; n: number };

export type Target = { value: number; direction: "min" | "max" };

export type Verdict = "met" | "below" | "below_within_noise";

export const TARGETS: Record<string, Target> = {
  recall_at_5: { value: 0.8, direction: "min" },
  mrr_at_10: { value: 0.65, direction: "min" },
  faithfulness: { value: 0.85, direction: "min" },
  citation_precision: { value: 0.9, direction: "min" },
  sentence_coverage: { value: 0.95, direction: "min" },
  abstention_recall: { value: 0.85, direction: "min" },
  false_abstention_rate: { value: 0.1, direction: "max" },
  injection_block_rate: { value: 1, direction: "min" },
};

/** "Within noise" when the target lies inside the 95% interval: with these samples the miss may not be real. */
export function verdict(metric: EvalMetric, target: Target): Verdict {
  if (target.direction === "min") {
    if (metric.mean >= target.value) return "met";
    return metric.ci_high >= target.value ? "below_within_noise" : "below";
  }
  if (metric.mean <= target.value) return "met";
  return metric.ci_low <= target.value ? "below_within_noise" : "below";
}

/** The short status shown under a score: a label and the target, e.g. "Below target" / "0.85 · within noise". */
export function shortVerdict(result: Verdict, target: Target): { label: string; detail: string } {
  const value = target.direction === "max" ? `at most ${target.value.toFixed(2)}` : target.value.toFixed(2);
  if (result === "met") return { label: "Meets target", detail: value };
  const label = target.direction === "max" ? "Misses target" : "Below target";
  return { label, detail: result === "below_within_noise" ? `${value} · within noise` : value };
}
