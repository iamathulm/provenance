"use client";

import { XIcon } from "lucide-react";
import { Dialog as SheetPrimitive } from "radix-ui";
import * as React from "react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const Sheet = SheetPrimitive.Root;
const SheetTrigger = SheetPrimitive.Trigger;

/** Side panel on a card surface with the floating shadow; Radix traps focus and restores it. */
function SheetContent({
  className,
  children,
  side = "right",
  ...props
}: React.ComponentProps<typeof SheetPrimitive.Content> & { side?: "left" | "right" }) {
  return (
    <SheetPrimitive.Portal>
      <SheetPrimitive.Overlay className="fixed inset-0 z-50 bg-surface-dark/20 data-[state=open]:animate-in data-[state=open]:fade-in-0" />
      <SheetPrimitive.Content
        data-side={side}
        className={cn(
          "fixed inset-y-0 z-50 flex h-full w-full flex-col bg-surface-card text-ink shadow-float duration-200 ease-out data-[state=open]:animate-in",
          side === "left"
            ? "left-0 border-r border-hairline data-[state=open]:slide-in-from-left-10 sm:max-w-[320px]"
            : "right-0 border-l border-hairline data-[state=open]:slide-in-from-right-10 md:max-w-[400px] md:rounded-l-lg",
          className,
        )}
        {...props}
      >
        {children}
        <SheetPrimitive.Close asChild>
          <Button variant="icon" className="absolute top-md right-md" aria-label="Close">
            <XIcon aria-hidden="true" />
          </Button>
        </SheetPrimitive.Close>
      </SheetPrimitive.Content>
    </SheetPrimitive.Portal>
  );
}

function SheetTitle({ className, ...props }: React.ComponentProps<typeof SheetPrimitive.Title>) {
  return (
    <SheetPrimitive.Title
      className={cn("text-2xl leading-[1.33] font-semibold tracking-[-0.35px] text-ink", className)}
      {...props}
    />
  );
}

export { Sheet, SheetContent, SheetTitle, SheetTrigger };
