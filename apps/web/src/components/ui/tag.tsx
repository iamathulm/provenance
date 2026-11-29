import * as React from "react";

import { cn } from "@/lib/utils";

/** Neutral pill for file types and similar labels. */
export function Tag({ className, ...props }: React.ComponentProps<"span">) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full border border-hairline bg-canvas px-[10px] py-xs font-mono text-xs leading-none text-charcoal",
        className,
      )}
      {...props}
    />
  );
}
