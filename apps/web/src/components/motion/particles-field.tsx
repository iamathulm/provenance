"use client";

import Particles from "@/components/bits/Particles";

import { useReducedMotion } from "./reduced-motion";
import { useTokenColour } from "./tokens";

/** A sparse, slow field behind the landing hero: no glow, lines, cursor play or click bursts. */
export function ParticlesField() {
  const reduce = useReducedMotion();
  const dot = useTokenColour("--color-on-primary", "white");
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0">
      <Particles
        particleCount={60}
        particleSpread={10}
        speed={0.04}
        particleColors={[dot]}
        particleBaseSize={60}
        sizeRandomness={0.6}
        alphaParticles
        opacity={0.25}
        glow={0}
        twinkle={0}
        connections={false}
        moveParticlesOnHover={false}
        clickBurst={false}
        drift="up"
        driftSpeed={0.15}
        pixelRatio={1.5}
        intro={false}
        paused={reduce}
        disableRotation={reduce}
        className="h-full w-full"
      />
    </div>
  );
}
