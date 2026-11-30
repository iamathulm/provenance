"use client";

import type { CSSProperties } from "react";

import CardNav from "@/components/bits/CardNav";

const REPO = "https://github.com/iamathulm/provenance";

// The kit's palette variables, pointed at design tokens: a solid cream bar, card tiles, the dark
// action for its call to action (the hero band is the page's one orange), the floating shadow only
// while open.
const TOKENS = {
  "--cn-panel": "var(--color-canvas)",
  "--cn-solid": "var(--color-canvas)",
  "--cn-edge": "var(--color-hairline)",
  "--cn-highlight": "transparent",
  "--cn-shadow": "var(--shadow-float)",
  "--cn-text": "var(--color-ink)",
  "--cn-muted": "var(--color-charcoal)",
  "--cn-hover": "var(--color-surface-bone)",
  "--cn-ring": "var(--color-ring-focus)",
  "--cn-tile": "var(--color-surface-card)",
  "--cn-tile-rim": "inset 0 0 0 1px var(--color-hairline)",
  "--cn-cta": "var(--color-action)",
  "--cn-cta-ink": "var(--color-on-action)",
  "--cn-cta-shadow": "none",
  "--cn-cta-hover": "brightness(1.1)",
} as CSSProperties;

export function LandingNav() {
  return (
    <CardNav
      logo={<span className="font-display text-xl font-bold tracking-[-0.3px] text-ink">Provenance</span>}
      logoAlt="Provenance home"
      logoHref="/"
      ariaLabel="Site"
      theme="light"
      surface="solid"
      openOn="click"
      cardEffect="fade"
      bounce={0}
      intro={false}
      cta={{ label: "Try the demo", href: "/sign-in" }}
      items={[
        {
          label: "Product",
          description: "Cited answers over your own documents.",
          links: [
            { label: "Try the demo", href: "/sign-in" },
            { label: "Sign in", href: "/sign-in" },
          ],
        },
        {
          label: "Evaluation",
          description: "Measured per collection, intervals included.",
          links: [{ label: "Evaluation report", href: `${REPO}/blob/main/docs/eval-report.md` }],
        },
        {
          label: "Source",
          description: "Open source, built on free tiers.",
          links: [
            { label: "Source on GitHub", href: REPO },
            { label: "Design brief", href: `${REPO}/blob/main/docs/requirements/DESIGN_BRIEF.md` },
          ],
        },
      ]}
      style={TOKENS}
    />
  );
}
