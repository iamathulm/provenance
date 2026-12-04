"use client";

import Particles from "@/components/bits/Particles";

import { useReducedMotion } from "./reduced-motion";
import { useTokenColour } from "./tokens";

/** A drifting field behind the landing hero, clearly visible but under the text: a light twinkle, no glow, lines, cursor play or click bursts. */
export function ParticlesField() {
  const reduce = useReducedMotion();
  const dot = useTokenColour("--color-on-primary", "white");
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0">
      <Particles
        particleCount={140}
        particleSpread={10}
        field
        speed={0.1}
        particleColors={[dot]}
        particleBaseSize={220}
        sizeRandomness={0.6}
        alphaParticles={false}
        opacity={0.75}
        glow={0}
        twinkle={0.3}
        connections={false}
        moveParticlesOnHover={false}
        clickBurst={false}
        drift="up"
        driftSpeed={0.35}
        pixelRatio={1.5}
        intro={false}
        paused={reduce}
        disableRotation={reduce}
        className="h-full w-full"
      />
    </div>
  );
}
