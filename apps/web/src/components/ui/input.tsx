import * as React from "react";

import { cn } from "@/lib/utils";

/** Single-line text input: a 44px pill on a card surface with a visible (3:1) border. */
function Input({ className, type, ...props }: React.ComponentProps<"input">) {
  return (
    <input
      type={type}
      data-slot="input"
      className={cn(
        "h-11 w-full min-w-0 rounded-full border border-charcoal bg-surface-card px-lg text-base text-ink outline-none placeholder:text-ash focus-visible:border-hairline-strong focus-visible:ring-3 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-badge-error",
        className,
      )}
      {...props}
    />
  );
}

export { Input };
