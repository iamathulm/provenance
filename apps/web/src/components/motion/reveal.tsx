"use client";

import type { ReactNode } from "react";

import AnimatedContent from "@/components/bits/AnimatedContent";
import ScrollReveal from "@/components/bits/ScrollReveal";

/** A section heading (h2) whose words rise and unblur once as it enters the screen. */
export function RevealHeading({ children, className }: { children: string; className?: string }) {
  return (
    <ScrollReveal
      mode="enter"
      effect="rise"
      splitBy="words"
      enableBlur
      blurStrength={4}
      baseOpacity={0}
      baseOffset={12}
      baseRotation={0}
      stagger={0.04}
      duration={0.5}
      containerClassName={`!my-0 ${className ?? ""}`}
      // The kit's span sets its own size, leading and weight; inherit the h2's design tokens.
      textClassName="[font-size:inherit]! [line-height:inherit]! [font-weight:inherit]!"
    >
      {children}
    </ScrollReveal>
  );
}

/** Section content that rises 24px and fades in once; no tilt, scale or blur. */
export function Reveal({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <AnimatedContent
      trigger="scroll"
      once
      distance={24}
      duration={0.5}
      ease="power2.out"
      initialOpacity={0}
      blur={0}
      tilt={0}
      rotate={0}
      scale={1}
      data-reveal=""
      className={className}
    >
      {children}
    </AnimatedContent>
  );
}
