"use client";

import { useEffect, useState } from "react";

/**
 * A design token's resolved colour (canvas-drawn effects cannot read CSS variables). Re-read when
 * the theme attribute changes, so effects follow Light / Dark / System.
 */
export function useTokenColour(name: string, fallback: string): string {
  const [colour, setColour] = useState(fallback);
  useEffect(() => {
    const read = () => {
      const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
      setColour(value || fallback);
    };
    read();
    const observer = new MutationObserver(read);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    media.addEventListener("change", read);
    return () => {
      observer.disconnect();
      media.removeEventListener("change", read);
    };
  }, [name, fallback]);
  return colour;
}
