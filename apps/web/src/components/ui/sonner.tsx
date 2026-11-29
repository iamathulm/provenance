"use client";

import { CircleCheck, Info, Loader2, OctagonX, TriangleAlert } from "lucide-react";
import type { CSSProperties } from "react";
import { Toaster as Sonner } from "sonner";

/** Toasts on a card surface with the floating (level 4) shadow; icons always paired with text. */
export function Toaster() {
  return (
    <Sonner
      theme="light"
      icons={{
        success: <CircleCheck aria-hidden="true" className="size-4 text-badge-success" />,
        info: <Info aria-hidden="true" className="size-4" />,
        warning: <TriangleAlert aria-hidden="true" className="size-4 text-badge-warning" />,
        error: <OctagonX aria-hidden="true" className="size-4 text-badge-error" />,
        loading: <Loader2 aria-hidden="true" className="size-4 animate-spin" />,
      }}
      style={
        {
          "--normal-bg": "var(--color-surface-card)",
          "--normal-text": "var(--color-ink)",
          "--normal-border": "var(--color-hairline)",
          "--border-radius": "var(--radius-md)",
        } as CSSProperties
      }
    />
  );
}
