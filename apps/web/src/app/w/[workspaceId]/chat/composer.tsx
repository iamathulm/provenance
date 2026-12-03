"use client";

import { useId, type FormEvent, type KeyboardEvent, type Ref } from "react";

import { StarButton } from "@/components/motion/star-button";

type Props = {
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => void | Promise<void>;
  busy: boolean;
  online: boolean;
  /** So the page can move focus here, e.g. after choosing a tour step. */
  inputRef?: Ref<HTMLTextAreaElement>;
};

/** Multiline composer: Enter asks, Shift+Enter adds a line. The draft lives in the parent. */
export function Composer({ value, onChange, onSubmit, busy, online, inputRef }: Props) {
  const id = useId();
  const ready = value.trim().length > 0 && !busy && online;

  function submit(event?: FormEvent) {
    event?.preventDefault();
    if (ready) void onSubmit();
  }

  function keyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      submit();
    }
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-sm">
      <label htmlFor={id} className="sr-only">
        Question
      </label>
      <div className="flex flex-col gap-md rounded-lg border border-charcoal bg-surface-card p-md focus-within:border-hairline-strong focus-within:ring-3 focus-within:ring-ring sm:flex-row sm:items-end">
        <textarea
          id={id}
          ref={inputRef}
          rows={2}
          maxLength={2000}
          value={value}
          placeholder="Ask about this workspace's documents"
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={keyDown}
          className="min-h-[48px] flex-1 resize-none bg-transparent px-sm py-xs text-base text-ink outline-none placeholder:text-ash"
        />
        <StarButton type="submit" tone="primary" busy={busy} disabled={!ready}>
          Ask
        </StarButton>
      </div>
      <p className="flex justify-between text-xs text-mute">
        <span>{online ? "Enter to ask, Shift+Enter for a new line" : "You're offline"}</span>
        <span className="font-mono">{value.length}/2000</span>
      </p>
    </form>
  );
}
