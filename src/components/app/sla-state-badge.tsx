"use client";

import { Badge } from "@/components/ui/badge";
import { isCaseClosed } from "@/lib/case-status";
import { slaState } from "@/lib/sla";
import type { SlaPriority } from "@/lib/database.types";
import { useNowSeconds } from "@/lib/use-now";

/**
 * Where a case stands against its SLA, as a badge: a clock counting down to
 * the due time (or up past it) to the second, or ทันเวลา / ช้า once stopped.
 * It keeps its own once-a-second clock so only the badge is drawn again.
 * Until the browser has a clock, an open case shows nothing here.
 */
export function SlaStateBadge({
  c,
  stoppedAt,
  className,
}: {
  c: { sla_priority: SlaPriority | null; sla_due_at: string | null; status: string };
  stoppedAt: string | null;
  className?: string;
}) {
  const now = useNowSeconds();
  if (now === null && !stoppedAt && !isCaseClosed(c.status)) return null;
  const state = slaState(c, stoppedAt, now ?? 0);
  if (!state) return null;
  const live = state.key === "due" || state.key === "overdue";
  return (
    <Badge tone={state.tone} className={live ? `tabular-nums ${className ?? ""}` : className}>
      {state.label}
    </Badge>
  );
}
