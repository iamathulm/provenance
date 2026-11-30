"use client";

import { Loader2 } from "lucide-react";
import type { ComponentProps } from "react";

import StarBorder from "@/components/bits/StarBorder";
import { cn } from "@/lib/utils";

import { useReducedMotion } from "./reduced-motion";
import { useTokenColour } from "./tokens";

type Props = Omit<ComponentProps<"button">, "color"> & { tone: "primary" | "dark"; busy?: boolean };

/**
 * The few most important actions: a pill button whose star circles its outline slowly at all times
 * and runs a fast lap on hover or focus, with no glow or sparkle. Under reduced motion the star stays
 * hidden until hover or focus. Same sizes as the primary/dark Button.
 */
export function StarButton({ tone, busy = false, disabled, className, children, ...props }: Props) {
  const reduce = useReducedMotion();
  const star = useTokenColour(tone === "primary" ? "--color-on-primary" : "--color-on-action", "white");
  return (
    // The star canvas reaches 48px past the button (room for glow, unused here). A 6px frame with
    // paint containment clips it just outside the outline, so a button near an edge never widens
    // the page; the negative margin keeps the layout unchanged.
    <span className="-m-1.5 flex p-1.5 [contain:paint]">
    <StarBorder
      as="button"
      {...props}
      aria-busy={busy || undefined}
      disabled={disabled || busy}
      hover={reduce ? "reveal" : "lap"}
      stars={1}
      glow={0}
      sparkle={false}
      clickPulse={false}
      thickness={1.5}
      radius={9999}
      duration={3.2}
      color={star}
      backgroundColor={tone === "primary" ? "var(--color-primary)" : "var(--color-action)"}
      textColor={tone === "primary" ? "var(--color-on-primary)" : "var(--color-on-action)"}
      borderColor="transparent"
      className={cn(
        "h-11 flex-1 gap-sm !px-xl !py-0 text-base !font-semibold whitespace-nowrap focus-visible:!outline-none focus-visible:ring-3 focus-visible:ring-ring",
        className,
      )}
    >
      {busy ? <Loader2 aria-hidden="true" className="size-4 animate-spin" /> : null}
      {children}
    </StarBorder>
    </span>
  );
}
