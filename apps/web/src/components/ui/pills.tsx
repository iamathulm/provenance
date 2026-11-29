"use client";

import { useRef } from "react";

import { cn } from "@/lib/utils";

type Option<T extends string> = { value: T; label: string };

type PillsProps<T extends string> = {
  label: string;
  options: Option<T>[];
  value: T;
  onChange: (value: T) => void;
  className?: string;
};

const STEP: Record<string, number> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };

/** Single-select sub-nav pills with radio-group semantics (roving focus, arrow keys). */
export function Pills<T extends string>({ label, options, value, onChange, className }: PillsProps<T>) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);

  function move(index: number, key: string) {
    const step = STEP[key];
    if (step === undefined) return;
    const next = (index + step + options.length) % options.length;
    onChange(options[next].value);
    refs.current[next]?.focus();
  }

  return (
    <div
      role="radiogroup"
      aria-label={label}
      className={cn("flex gap-sm overflow-x-auto pb-xxs", className)}
    >
      {options.map((option, index) => {
        const checked = option.value === value;
        return (
          <button
            key={option.value}
            ref={(node) => {
              refs.current[index] = node;
            }}
            type="button"
            role="radio"
            aria-checked={checked}
            tabIndex={checked ? 0 : -1}
            onClick={() => onChange(option.value)}
            onKeyDown={(event) => {
              if (event.key in STEP) {
                event.preventDefault();
                move(index, event.key);
              }
            }}
            className={cn(
              "h-10 shrink-0 rounded-full border px-lg text-sm font-semibold transition-colors duration-150 outline-none focus-visible:ring-3 focus-visible:ring-ring lg:h-9",
              checked
                ? "border-surface-dark bg-surface-dark text-on-dark"
                : "border-hairline bg-surface-card text-ink hover:bg-surface-bone",
            )}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
