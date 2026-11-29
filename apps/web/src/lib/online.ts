"use client";

import { useSyncExternalStore } from "react";

import type { ApiError } from "./api/errors";

/**
 * Online means the browser reports a network and the last API request reached the server. A failed
 * request (`code "offline"`) flips it until the next request that gets an answer.
 */
let browserOffline: boolean | null = null;
let unreachable = false;
const listeners = new Set<() => void>();

function notify(): void {
  for (const listener of listeners) listener();
}

function onOnline(): void {
  browserOffline = false;
  notify();
}

function onOffline(): void {
  browserOffline = true;
  notify();
}

const PROBE_MS = 5_000;
let probe: ReturnType<typeof setInterval> | null = null;

/** While the API is unreachable nothing else may ask again (actions are disabled), so poll it. */
function probeUntilReachable(): void {
  if (probe !== null) return;
  probe = setInterval(async () => {
    try {
      const response = await fetch(`${window.location.origin}/api/healthz`, { cache: "no-store" });
      if (response.ok) reportRequest(null);
    } catch {
      // still unreachable; try again on the next tick
    }
  }, PROBE_MS);
}

export function reportRequest(error: ApiError | null): void {
  const next = error?.code === "offline";
  if (next && probe === null && typeof window !== "undefined") probeUntilReachable();
  if (!next && probe !== null) {
    clearInterval(probe);
    probe = null;
  }
  if (next !== unreachable) {
    unreachable = next;
    notify();
  }
}

function subscribe(listener: () => void): () => void {
  if (listeners.size === 0) {
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
  }
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    }
  };
}

function snapshot(): boolean {
  const offline = browserOffline ?? !navigator.onLine;
  return !offline && !unreachable;
}

export function useOnline(): boolean {
  return useSyncExternalStore(subscribe, snapshot, () => true);
}
