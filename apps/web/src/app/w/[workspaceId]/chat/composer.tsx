"use client";

import type { Ref } from "react";

import PromptBar from "@/components/bits/PromptBar";

const MAX_LENGTH = 2000;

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
  return (
    <div className="flex flex-col gap-sm">
      <PromptBar
        value={value}
        onValueChange={onChange}
        onSend={() => void onSubmit()}
        busy={busy}
        disabled={!online}
        maxLength={MAX_LENGTH}
        label="Question"
        sendLabel="Ask"
        placeholder="Ask about this workspace's documents"
        tilt={6}
        inputRef={inputRef}
      />
      <p className="flex justify-between text-xs text-mute">
        <span>{online ? "Enter to ask, Shift+Enter for a new line" : "You're offline"}</span>
        <span className="font-mono">
          {value.length}/{MAX_LENGTH}
        </span>
      </p>
    </div>
  );
}
