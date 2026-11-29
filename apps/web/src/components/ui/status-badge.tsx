import { CircleAlert, CircleCheck, CircleDashed, Clock, LoaderCircle, type LucideIcon } from "lucide-react";

import { cn } from "@/lib/utils";

export type VersionStatus = "queued" | "processing" | "ready" | "partial" | "failed";

type Tone = "success" | "warning" | "error" | "neutral";

const STATUS: Record<VersionStatus, { label: string; tone: Tone; icon: LucideIcon }> = {
  queued: { label: "Queued", tone: "neutral", icon: Clock },
  processing: { label: "Processing", tone: "neutral", icon: LoaderCircle },
  ready: { label: "Indexed", tone: "success", icon: CircleCheck },
  partial: { label: "Partial", tone: "warning", icon: CircleDashed },
  failed: { label: "Failed", tone: "error", icon: CircleAlert },
};

const TONE: Record<Tone, string> = {
  success: "bg-surface-success text-badge-success border-badge-success",
  warning: "bg-surface-warning text-badge-warning border-badge-warning",
  error: "bg-surface-error text-badge-error border-badge-error",
  neutral: "bg-surface-card text-charcoal border-hairline",
};

/** Status is never colour alone: an icon and a text label, always. */
export function StatusBadge({ status, className }: { status: VersionStatus; className?: string }) {
  const { label, tone, icon: Icon } = STATUS[status];
  return (
    <span
      className={cn(
        "inline-flex items-center gap-xs rounded-full border px-[10px] py-xs text-xs leading-none",
        TONE[tone],
        className,
      )}
    >
      <Icon aria-hidden="true" className="size-3.5" />
      {label}
    </span>
  );
}
