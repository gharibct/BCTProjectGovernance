import { CheckCircle2, MinusCircle, XCircle } from "lucide-react";

import { cn } from "@/lib/utils";
import type { IntegrationRunStatus } from "@/lib/api/integration-runs";

// Status is never colour alone: every badge carries an icon and a word.
export const RUN_STATUS: Record<IntegrationRunStatus, { label: string; icon: typeof CheckCircle2; className: string }> = {
  SUCCESS: { label: "Success", icon: CheckCircle2, className: "border-emerald-200 bg-emerald-50 text-emerald-800" },
  FAILED: { label: "Failed", icon: XCircle, className: "border-red-200 bg-red-50 text-red-800" },
  SKIPPED: { label: "Skipped", icon: MinusCircle, className: "border-slate-200 bg-slate-50 text-slate-700" },
};

export function RunStatusBadge({ status, className }: { status: IntegrationRunStatus; className?: string }) {
  const s = RUN_STATUS[status];
  const Icon = s.icon;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap",
        s.className,
        className,
      )}
    >
      <Icon className="size-3.5" aria-hidden />
      {s.label}
    </span>
  );
}

export function formatDateTime(value: string | null | undefined): string {
  if (!value) return "—";
  return new Date(value).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

export function timeAgo(value: string | null | undefined, now: number = Date.now()): string {
  if (!value) return "never";
  const minutes = Math.round((now - new Date(value).getTime()) / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `${hours} h ago`;
  return `${Math.round(hours / 24)} days ago`;
}

export function formatDuration(start: string, end: string | null): string {
  if (!end) return "—";
  const seconds = Math.max(0, Math.round((new Date(end).getTime() - new Date(start).getTime()) / 1000));
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  return minutes < 60 ? `${minutes}m ${seconds % 60}s` : `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

export function triggerLabel(trigger: string): string {
  return trigger === "SCHEDULED" ? "Scheduled" : trigger === "MANUAL" ? "Manual" : trigger;
}
