"use client";

import dynamic from "next/dynamic";
import { useEffect, useState } from "react";

// WebGL particles load on the landing page only, after hydration, so no other route carries them.
const ParticlesField = dynamic(
  () => import("@/components/motion/particles-field").then((m) => m.ParticlesField),
  { ssr: false },
);

/**
 * Decorative, so it starts once the browser is idle (at most 2 s after hydration): the heading,
 * the buttons and the first scroll are not made to share the main thread with it.
 */
export function HeroBackground() {
  const [idle, setIdle] = useState(false);
  useEffect(() => {
    if (typeof window.requestIdleCallback !== "function") {
      const timer = setTimeout(() => setIdle(true), 0);
      return () => clearTimeout(timer);
    }
    const handle = window.requestIdleCallback(() => setIdle(true), { timeout: 2_000 });
    return () => window.cancelIdleCallback(handle);
  }, []);
  return idle ? <ParticlesField /> : null;
}
