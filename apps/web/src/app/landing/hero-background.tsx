"use client";

import dynamic from "next/dynamic";

// WebGL particles load on the landing page only, after hydration, so no other route carries them.
const ParticlesField = dynamic(
  () => import("@/components/motion/particles-field").then((m) => m.ParticlesField),
  { ssr: false },
);

export function HeroBackground() {
  return <ParticlesField />;
}
