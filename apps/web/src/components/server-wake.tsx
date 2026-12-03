"use client";

import { useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { ApiError } from "@/lib/api/errors";

const POLL_MS = 3_000;
const PROBE_TIMEOUT_MS = 3_000;
const GIVE_UP_MS = 180_000;

type Phase = "checking" | "ready" | "waking" | "failed";

const WAKE_EVENT = "provenance:server-wake";

/**
 * Query and mutation error hook: a gateway error (the proxy gave up while the API was asleep) means
 * the server went to sleep after the page loaded, so check again and show the banner.
 */
export function wakeOnGatewayError(error: unknown): void {
  if (error instanceof ApiError && error.code === "bad_gateway") {
    window.dispatchEvent(new Event(WAKE_EVENT));
  }
}

/** True when the API answers /readyz with 200 within the probe timeout. */
async function isReady(): Promise<boolean> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS);
  try {
    const response = await fetch("/api/readyz", { cache: "no-store", signal: controller.signal });
    return response.ok;
  } catch {
    return false; // asleep, unreachable or too slow: all mean "still starting"
  } finally {
    clearTimeout(timer);
  }
}

/**
 * The cloud API sleeps when nobody uses it and usually wakes in under half a minute. Until /readyz says
 * ready, show that it is starting (with a running count) instead of letting requests fail with
 * "could not be reached"; once ready, refetch everything that failed meanwhile.
 */
export function ServerWake() {
  const client = useQueryClient();
  const [phase, setPhase] = useState<Phase>("checking");
  const [seconds, setSeconds] = useState(0);
  const [attempt, setAttempt] = useState(0);
  const started = useRef(0);
  const recovering = useRef(false); // something failed while asleep: refetch once ready
  const phaseRef = useRef<Phase>("checking");

  useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);

  useEffect(() => {
    function wake() {
      if (phaseRef.current !== "ready") return; // already checking or showing the banner
      recovering.current = true;
      setSeconds(0);
      setPhase("waking");
      setAttempt((n) => n + 1);
    }
    window.addEventListener(WAKE_EVENT, wake);
    return () => window.removeEventListener(WAKE_EVENT, wake);
  }, []);

  const watch = useCallback(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    started.current = Date.now();

    async function probe() {
      const ready = await isReady();
      if (stopped) return;
      if (ready) {
        setPhase("ready");
        if (recovering.current) {
          recovering.current = false;
          void client.invalidateQueries();
        }
        return;
      }
      recovering.current = true;
      const elapsed = Date.now() - started.current;
      setSeconds(Math.round(elapsed / 1000));
      if (elapsed >= GIVE_UP_MS) {
        setPhase("failed");
        return;
      }
      setPhase("waking");
      timer = setTimeout(probe, POLL_MS);
    }

    void probe();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [client]);

  useEffect(() => watch(), [watch, attempt]);

  if (phase === "checking" || phase === "ready") return null;
  return (
    <div
      role="status"
      className="fixed inset-x-0 bottom-lg z-50 mx-auto flex w-fit max-w-[calc(100%-32px)] items-center gap-md rounded-full border border-hairline bg-surface-bone px-xl py-md text-sm text-ink shadow-float"
    >
      {phase === "waking" ? (
        <>
          <Loader2 aria-hidden="true" className="size-4 shrink-0 animate-spin" />
          <span>
            Starting the demo server… <span aria-hidden="true">{seconds} s. </span>The free server
            sleeps when unused and usually wakes in under half a minute.
          </span>
        </>
      ) : (
        <>
          <span>The demo server did not start. Try again in a minute.</span>
          <Button
            variant="dark"
            onClick={() => {
              setPhase("checking");
              setSeconds(0);
              setAttempt((n) => n + 1);
            }}
          >
            Try again
          </Button>
        </>
      )}
    </div>
  );
}
