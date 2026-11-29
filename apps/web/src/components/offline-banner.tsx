"use client";

import { WifiOff } from "lucide-react";

import { useOnline } from "@/lib/online";

export function OfflineBanner() {
  const online = useOnline();
  if (online) return null;
  return (
    <div
      role="status"
      className="flex items-center justify-center gap-sm border-b border-badge-warning bg-surface-warning px-lg py-sm text-sm text-badge-warning"
    >
      <WifiOff aria-hidden="true" className="size-4" />
      <span>You&apos;re offline. Changes are paused until the connection returns.</span>
    </div>
  );
}
