"use client";

import ThoughtLine from "@/components/bits/ThoughtLine";

import { useReducedMotion } from "./reduced-motion";

type Props = { label: string; steps: string[]; working: boolean; seconds?: number };

/**
 * The answer's stages as one quiet line with a live timer, folding to "Answered · N steps" when
 * done. Hidden from assistive tech: the chat's own polite live region already announces stages.
 */
export function Thinking({ label, steps, working, seconds }: Props) {
  const reduce = useReducedMotion();
  return (
    <div aria-hidden="true" inert data-testid="thought-line" className="font-mono text-[11px] text-charcoal">
      <ThoughtLine
        label={label}
        doneLabel={`Answered · ${steps.length} ${steps.length === 1 ? "step" : "steps"}`}
        steps={steps}
        working={working}
        glyph="dot"
        shimmer={false}
        breathDepth={reduce ? 0 : 0.25}
        collapsible
        collapseOnSettle
        // A line mounted after the answer finished never ran its own timer: show the stored time.
        elapsed={working ? undefined : seconds}
        showTimer={working || seconds !== undefined}
        color="var(--color-charcoal)"
        glyphColor="var(--color-ink)"
        fontSize={12}
      />
    </div>
  );
}
