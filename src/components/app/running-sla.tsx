import { Badge } from "@/components/ui/badge";
import { SlaStateBadge } from "@/components/app/sla-state-badge";
import { fmtDateTime } from "@/lib/format";
import { slaDueLabel, slaMeta, type RunningSla } from "@/lib/sla";

/**
 * The SLA of the case a job answers, beside its หาช่าง mark: how long is left
 * to find a technician in. `sla` comes from `runningSla`, so there is nothing
 * to show once the clock has stopped.
 */
export function RunningSlaBadges({ sla }: { sla: RunningSla | null | undefined }) {
  const meta = slaMeta(sla?.sla_priority);
  if (!sla || !meta) return null;
  return (
    <span
      className="inline-flex flex-wrap items-center gap-1"
      title={`SLA ${meta.short} · ${slaDueLabel(sla.sla_priority)} ${fmtDateTime(sla.sla_due_at)}`}
    >
      <Badge tone={meta.tone}>SLA {meta.short}</Badge>
      <SlaStateBadge c={sla} stoppedAt={null} />
    </span>
  );
}
