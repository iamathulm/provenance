import * as React from "react";

import { cn } from "@/lib/utils";

/** Static placeholder block: no pulse (the brief allows no ambient animation). */
function Skeleton({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="skeleton"
      aria-hidden="true"
      className={cn("rounded-md bg-surface-bone", className)}
      {...props}
    />
  );
}

export { Skeleton };
