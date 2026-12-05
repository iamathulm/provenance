"use client";

import GradientText from "@/components/bits/GradientText";

/**
 * The wordmark: the one place the gradient text is used. A slow drift between ink and the brand
 * orange; the kit holds it still when the visitor asked for less motion.
 */
export function BrandName() {
  return (
    <GradientText
      colors={["var(--color-ink)", "var(--color-primary)", "var(--color-ink)"]}
      animationSpeed={10}
      className="font-display text-xl font-bold tracking-[-0.3px]"
    >
      Provenance
    </GradientText>
  );
}
