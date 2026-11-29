"use client";

import { useId, useState } from "react";

import { cn } from "@/lib/utils";

type Tab = { id: string; label: string; content: string };

type CodeBlockProps =
  | { label: string; tabs: Tab[]; children?: never; className?: string }
  | { label: string; children: string; tabs?: never; className?: string };

/** Dark code well for SQL, IDs, scores and diagnostics: always monospace, never light grey. */
export function CodeBlock({ label, tabs, children, className }: CodeBlockProps) {
  const [active, setActive] = useState(tabs?.[0]?.id ?? "");
  const id = useId();
  const content = tabs ? (tabs.find((tab) => tab.id === active)?.content ?? "") : children;

  return (
    <figure
      aria-label={label}
      className={cn("overflow-hidden rounded-md bg-surface-dark text-on-dark", className)}
    >
      {tabs ? (
        <div role="tablist" aria-label={label} className="flex gap-xs bg-surface-deep px-md pt-sm">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              id={`${id}-${tab.id}`}
              aria-selected={tab.id === active}
              aria-controls={`${id}-panel`}
              onClick={() => setActive(tab.id)}
              className={cn(
                "rounded-xs border-b-2 px-sm py-xs font-mono text-[11px] leading-normal outline-none focus-visible:ring-3 focus-visible:ring-ring",
                tab.id === active ? "border-brand text-on-dark" : "border-transparent text-on-dark-mute",
              )}
            >
              {tab.label}
            </button>
          ))}
        </div>
      ) : null}
      <pre
        id={`${id}-panel`}
        role={tabs ? "tabpanel" : undefined}
        aria-labelledby={tabs ? `${id}-${active}` : undefined}
        tabIndex={0}
        className="overflow-x-auto p-xl font-mono text-sm leading-[1.43] whitespace-pre-wrap outline-none focus-visible:ring-3 focus-visible:ring-ring"
      >
        <code>{content}</code>
      </pre>
    </figure>
  );
}
