"use client";

/**
 * Prompt bar, adapted from React Bits (https://reactbits.dev/micro/prompt-bar). Kept: the auto-growing
 * textarea, Enter/Shift+Enter, and the send button whose arrow melts into a square while busy, with
 * its squash, tilt and press. Dropped: the @/slash menus, model and effort pickers, attachments,
 * dictation and sparks, which Provenance has no use for. Colours come from design tokens.
 */
import { animate, useMotionValue, useMotionValueEvent } from "motion/react";
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type Ref } from "react";

import { useReducedMotion } from "@/components/motion/reduced-motion";

export interface PromptBarProps {
  value: string;
  onValueChange: (value: string) => void;
  onSend?: () => void;
  /** Shows the stop mark and ignores sends: an answer is on its way. */
  busy?: boolean;
  /** Blocks sending (e.g. offline) but leaves the draft editable. */
  disabled?: boolean;
  placeholder?: string;
  maxLength?: number;
  /** Accessible name of the textarea. */
  label?: string;
  /** Accessible name of the send button. */
  sendLabel?: string;
  /** Degrees the send mark leans while it morphs. */
  tilt?: number;
  squash?: number;
  /** Scale of the send button while pressed. */
  pressScale?: number;
  morphDuration?: number;
  maxRows?: number;
  inputRef?: Ref<HTMLTextAreaElement>;
  className?: string;
}

const ARROW_UP = [12, 4.5, 18.5, 11, 14.25, 11, 14.25, 19.5, 9.75, 19.5, 9.75, 11, 5.5, 11];
const SQUARE = [12, 6, 18, 6, 18, 12, 18, 18, 6, 18, 6, 12, 6, 6];
const EASE_IN_OUT: [number, number, number, number] = [0.77, 0, 0.175, 1];
const LINE = 24;

const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const pathAt = (a: number[], b: number[], t: number) => {
  let d = "";
  for (let i = 0; i < a.length; i += 2) {
    d += `${i ? "L" : "M"}${mix(a[i], b[i], t).toFixed(2)} ${mix(a[i + 1], b[i + 1], t).toFixed(2)}`;
  }
  return `${d}Z`;
};

type GlyphProps = { busy: boolean; morphDuration: number; squash: number; tilt: number };

function SendGlyph({ busy, morphDuration, squash, tilt }: GlyphProps) {
  const reduce = useReducedMotion();
  const svgRef = useRef<SVGSVGElement>(null);
  const pathRef = useRef<SVGPathElement>(null);
  const dir = useRef(busy ? 1 : -1);
  const t = useMotionValue(busy ? 1 : 0);

  useEffect(() => {
    const target = busy ? 1 : 0;
    dir.current = busy ? 1 : -1;
    if (t.get() === target) return undefined;
    const controls = animate(t, target, reduce ? { duration: 0 } : { duration: morphDuration / 1000, ease: EASE_IN_OUT });
    return () => controls.stop();
  }, [busy, morphDuration, reduce, t]);

  useMotionValueEvent(t, "change", (v) => {
    pathRef.current?.setAttribute("d", pathAt(ARROW_UP, SQUARE, v));
    const goo = reduce ? 0 : Math.sin(v * Math.PI);
    const sx = 1 - squash * goo;
    if (svgRef.current) {
      svgRef.current.style.transform = goo ? `rotate(${dir.current * tilt * goo}deg) scale(${sx}, ${1 / sx})` : "";
    }
  });

  return (
    <svg
      ref={svgRef}
      className="block size-4 origin-center"
      viewBox="0 0 24 24"
      aria-hidden="true"
      fill="currentColor"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinejoin="round"
    >
      <path ref={pathRef} d={pathAt(ARROW_UP, SQUARE, t.get())} />
    </svg>
  );
}

export default function PromptBar({
  value,
  onValueChange,
  onSend,
  busy = false,
  disabled = false,
  placeholder,
  maxLength,
  label = "Prompt",
  sendLabel = "Send",
  tilt = 6,
  squash = 0.12,
  pressScale = 0.96,
  morphDuration = 240,
  maxRows = 6,
  inputRef,
  className = "",
}: PromptBarProps) {
  const reduce = useReducedMotion();
  const ownRef = useRef<HTMLTextAreaElement | null>(null);
  const [pressed, setPressed] = useState(false);
  const canSend = value.trim().length > 0 && !busy && !disabled;
  const armed = busy || canSend;

  function setRefs(node: HTMLTextAreaElement | null) {
    ownRef.current = node;
    if (typeof inputRef === "function") inputRef(node);
    else if (inputRef) inputRef.current = node;
  }

  // Grow with the draft up to maxRows, then scroll.
  useLayoutEffect(() => {
    const el = ownRef.current;
    if (!el) return;
    el.style.height = "0px";
    const max = LINE * maxRows;
    el.style.height = `${Math.min(el.scrollHeight, max)}px`;
    el.style.overflowY = el.scrollHeight > max ? "auto" : "hidden";
  }, [value, maxRows]);

  const send = () => {
    if (canSend) onSend?.();
  };

  const keyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    // Safari ends a composition before the confirming Enter arrives, and marks that key code 229.
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing && event.keyCode !== 229) {
      event.preventDefault();
      send();
    }
  };

  const down = (event: PointerEvent<HTMLButtonElement>) => {
    if (event.button === 0 && canSend) setPressed(true);
  };
  const up = () => setPressed(false);

  return (
    <div
      className={`flex items-end gap-sm rounded-lg border border-charcoal bg-surface-card p-md focus-within:border-hairline-strong focus-within:ring-3 focus-within:ring-ring${className ? ` ${className}` : ""}`}
    >
      <textarea
        ref={setRefs}
        rows={1}
        value={value}
        maxLength={maxLength}
        placeholder={placeholder}
        aria-label={label}
        onChange={(event) => onValueChange(event.target.value)}
        onKeyDown={keyDown}
        className="block min-h-6 w-full flex-1 resize-none bg-transparent px-sm py-xs text-base leading-6 text-ink outline-none [overflow-wrap:anywhere] placeholder:text-ash"
      />
      <button
        type="button"
        disabled={!canSend}
        aria-label={busy ? "Answering" : sendLabel}
        data-armed={armed ? "" : undefined}
        data-busy={busy ? "" : undefined}
        onPointerDown={down}
        onPointerUp={up}
        onPointerCancel={up}
        onPointerLeave={up}
        onClick={send}
        style={pressed && !reduce ? { transform: `scale(${pressScale})` } : undefined}
        className="inline-grid size-10 flex-none cursor-pointer place-items-center rounded-full bg-surface-bone text-ash outline-none transition-[background-color,color,transform] duration-200 focus-visible:ring-3 focus-visible:ring-ring disabled:cursor-default data-[armed]:bg-action data-[armed]:text-on-action"
      >
        <SendGlyph busy={busy} morphDuration={morphDuration} squash={squash} tilt={tilt} />
      </button>
    </div>
  );
}
