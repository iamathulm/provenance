import { cva, type VariantProps } from "class-variance-authority";
import { Loader2 } from "lucide-react";
import { Slot } from "radix-ui";
import * as React from "react";

import { cn } from "@/lib/utils";

/**
 * Buttons per DESIGN_BRIEF: all pills. `primary` (the one orange per viewport), `dark` for other
 * primary-weight actions, `outline` for secondary, `ghost` inside answers and cards, `icon` 36px
 * (44px on touch widths).
 */
const buttonVariants = cva(
  "inline-flex shrink-0 items-center justify-center gap-sm rounded-full font-semibold whitespace-nowrap transition-colors duration-150 ease-out outline-none select-none focus-visible:ring-3 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        primary: "h-11 bg-primary px-xl text-base text-on-primary hover:bg-primary-pressed active:bg-primary-pressed",
        dark: "h-11 bg-surface-dark px-xl text-base text-on-dark hover:bg-surface-deep",
        outline:
          "h-11 border border-hairline-strong bg-surface-card px-xl text-base text-ink hover:bg-surface-bone",
        ghost: "h-11 px-lg text-sm text-ink hover:bg-surface-bone aria-pressed:bg-surface-bone lg:h-9",
        icon: "size-11 border border-hairline bg-surface-card text-ink hover:bg-surface-bone lg:size-9",
      },
    },
    defaultVariants: { variant: "outline" },
  },
);

type ButtonProps = React.ComponentProps<"button"> &
  VariantProps<typeof buttonVariants> & { asChild?: boolean; busy?: boolean };

function Button({ className, variant, asChild = false, busy = false, children, disabled, ...props }: ButtonProps) {
  const Comp = asChild ? Slot.Root : "button";
  return (
    <Comp
      data-slot="button"
      data-variant={variant ?? "outline"}
      aria-busy={busy || undefined}
      disabled={asChild ? undefined : disabled || busy}
      className={cn(buttonVariants({ variant, className }))}
      {...props}
    >
      {asChild ? (
        children
      ) : (
        <>
          {busy ? <Loader2 aria-hidden="true" className="animate-spin" /> : null}
          {children}
        </>
      )}
    </Comp>
  );
}

export { Button };
