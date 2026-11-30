"use client";

import type { CSSProperties, ReactNode } from "react";

import MagicBento from "@/components/bits/MagicBento";

import { useReducedMotion } from "./reduced-motion";
import { useTokenColour } from "./tokens";

type Cell = { id: string; content: ReactNode; colSpan?: number };

// The kit's palette variables, pointed at design tokens: flat card surface, hairline edge, no
// shadow (the brief keeps shadows for floating surfaces), and a faint edge light, no spotlight.
const TOKENS = {
  "--mb-surface": "var(--color-surface-card)",
  "--mb-edge": "var(--color-hairline)",
  "--mb-highlight": "transparent",
  "--mb-shadow": "none",
  "--mb-ink": "var(--color-ink)",
  "--mb-muted": "var(--color-charcoal)",
  "--mb-faint": "var(--color-mute)",
  "--mb-line": "var(--color-hairline)",
  "--mb-focus": "var(--color-ring-focus)",
  "--mb-glow-alpha": 0.35,
  "--mb-spot-alpha": 0,
} as CSSProperties;

/**
 * A bento grid for insight tiles: the cursor-following edge light on each card, nothing else
 * (no stars, tilt, magnetism, click ripple, intro or spotlight). Content keeps its own semantics.
 */
export function Bento({ cells, columns = 4 }: { cells: Cell[]; columns?: number }) {
  const reduce = useReducedMotion();
  const edge = useTokenColour("--color-ink", "rgb(32, 32, 32)");
  return (
    <MagicBento
      items={cells.map((cell) => ({ id: cell.id, content: cell.content, colSpan: cell.colSpan }))}
      columns={columns}
      rowHeight={156}
      gap={12}
      radius={10}
      theme="light"
      glowColor={edge}
      textAutoHide={false}
      enableBorderGlow={!reduce}
      enableSpotlight={false}
      enableStars={false}
      enableTilt={false}
      enableMagnetism={false}
      clickEffect={false}
      intro={false}
      disableAnimations={reduce}
      style={TOKENS}
    />
  );
}
