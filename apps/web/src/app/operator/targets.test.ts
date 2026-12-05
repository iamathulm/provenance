import { describe, expect, it } from "vitest";

import { shortVerdict, TARGETS, verdict } from "./targets";

describe("shortVerdict", () => {
  it.each([
    ["met", "recall_at_5", { label: "Meets target", detail: "0.80" }],
    ["below_within_noise", "faithfulness", { label: "Below target", detail: "0.85 · within noise" }],
    ["below", "mrr_at_10", { label: "Below target", detail: "0.65" }],
  ] as const)("says %s for %s briefly", (result, key, expected) => {
    expect(shortVerdict(result, TARGETS[key])).toEqual(expected);
  });

  it("reads a maximum target as at most, and calls a miss a miss", () => {
    expect(shortVerdict("met", TARGETS.false_abstention_rate)).toEqual({ label: "Meets target", detail: "at most 0.10" });
    expect(shortVerdict("below", TARGETS.false_abstention_rate)).toEqual({ label: "Misses target", detail: "at most 0.10" });
  });
});

const metric = (mean: number, low: number, high: number) => ({ mean, ci_low: low, ci_high: high, n: 10 });

describe("verdict", () => {
  it("meets a minimum target when the mean reaches it", () => {
    expect(verdict(metric(0.92, 0.8, 1), TARGETS.recall_at_5)).toBe("met");
  });

  it("is below, within noise, when the target lies inside the interval", () => {
    expect(verdict(metric(0.817, 0.65, 0.95), TARGETS.faithfulness)).toBe("below_within_noise");
  });

  it("is plainly below when the whole interval misses the target", () => {
    expect(verdict(metric(0.581, 0.5, 0.64), TARGETS.mrr_at_10)).toBe("below");
  });

  it("reads a maximum target the other way round", () => {
    expect(verdict(metric(0.05, 0, 0.1), TARGETS.false_abstention_rate)).toBe("met");
    expect(verdict(metric(0.3, 0.2, 0.4), TARGETS.false_abstention_rate)).toBe("below");
  });

  it("has a target for each metric the design sets one for", () => {
    expect(Object.keys(TARGETS).sort()).toEqual([
      "abstention_recall",
      "citation_precision",
      "faithfulness",
      "false_abstention_rate",
      "injection_block_rate",
      "mrr_at_10",
      "recall_at_5",
      "sentence_coverage",
    ]);
  });
});
