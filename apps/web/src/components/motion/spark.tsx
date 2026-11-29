"use client";

import type { ReactNode } from "react";

import ClickSpark from "@/components/bits/ClickSpark";

import { useReducedMotion } from "./reduced-motion";

/** Buttons and button-like links spark briefly in their own text colour; nothing else does. */
export function SparkLayer({ children }: { children: ReactNode }) {
  const reduce = useReducedMotion();
  return (
    <ClickSpark
      targets="button:not(:disabled), [role='button'], a[data-spark]"
      sparkColor="currentColor"
      sparkCount={6}
      sparkSize={9}
      sparkRadius={18}
      sparkWidth={1.5}
      duration={300}
      shape="line"
      glow={0}
      disabled={reduce}
      className="flex min-h-full flex-1 flex-col"
    >
      {children}
    </ClickSpark>
  );
}
