import type { SlaPriority } from "@/lib/database.types";
import { bangkokDay } from "@/lib/format";

type Tone = "default" | "primary" | "success" | "warning" | "danger" | "info" | "muted";

/**
 * Shell's work-order priorities and the response each one is owed
 * (ART008 Section V).
 *
 * `response` is the contract's own range. The actual target inside it is set by
 * Shell from the site's Tier and the asset's priority, which the CRM does not
 * hold, so `proposedDue` starts from the tight end of the range and the person
 * opening the case moves the due time if Shell gave them a longer one. A case
 * that shows late too early is a phone call; one that shows on time while it
 * is late is a penalty.
 */
export const SLA_PRIORITIES: {
  value: SlaPriority;
  label: string;
  response: string;
  tone: Tone;
  /** The tight end of the range: hours, or "sbd" for same business day. */
  due: number | "sbd";
}[] = [
  { value: "P5", label: "เหตุฉุกเฉิน / น้ำมันหมดทั้งสถานี", response: "4 ชม.", tone: "danger", due: 4 },
  { value: "P4", label: "HSSE — ทำให้ปลอดภัย (Make safe)", response: "4 ชม. / ภายในวัน", tone: "danger", due: 4 },
  { value: "P3", label: "อุปกรณ์ใช้งานไม่ได้", response: "ภายในวัน – 24 ชม.", tone: "warning", due: "sbd" },
  { value: "P2", label: "ใช้งานได้ แต่กระทบการขาย", response: "24 ชม. – 5 วัน", tone: "info", due: 24 },
  { value: "P1", label: "ความสวยงาม (Look & feel)", response: "5 – 30 วัน", tone: "muted", due: 5 * 24 },
];

export const isSlaPriority = (v: unknown): v is SlaPriority =>
  SLA_PRIORITIES.some((p) => p.value === v);

export const slaMeta = (v: SlaPriority | null | undefined) =>
  SLA_PRIORITIES.find((p) => p.value === v) ?? null;

const HOUR = 3600_000;

/**
 * The due time a priority proposes, counted from when the case came in.
 *
 * "Same business day" is read as the end of that Bangkok calendar day. The
 * contract does not define business hours, so this is the plain reading; a
 * case logged late in the evening gets little time and its due time can be
 * moved to what Shell actually expects.
 */
export function proposedDue(priority: SlaPriority, from: string | Date): string | null {
  const meta = slaMeta(priority);
  const start = from instanceof Date ? from : new Date(from);
  if (!meta || Number.isNaN(start.getTime())) return null;
  if (meta.due === "sbd") {
    const day = bangkokDay(start);
    return new Date(`${day}T23:59:59+07:00`).toISOString();
  }
  return new Date(start.getTime() + meta.due * HOUR).toISOString();
}

/** "3 ชม. 20 นาที", "2 วัน 4 ชม." — the coarse half of a duration. */
export function fmtSpan(ms: number): string {
  const min = Math.max(0, Math.round(ms / 60_000));
  const d = Math.floor(min / 1440);
  const h = Math.floor((min % 1440) / 60);
  const m = min % 60;
  if (d > 0) return h ? `${d} วัน ${h} ชม.` : `${d} วัน`;
  if (h > 0) return m ? `${h} ชม. ${m} นาที` : `${h} ชม.`;
  return `${m} นาที`;
}

export type SlaState = {
  key: "met" | "missed" | "due" | "overdue" | "unrecorded";
  label: string;
  tone: Tone;
};

/**
 * Where a case stands against its SLA.
 *
 * The clock stops when a technician starts work on site — the earliest
 * `started_at` among the case's work orders. That is the moment a response is
 * something the customer can see; a job being accepted on a phone is not.
 * Returns null for a case with no SLA, and needs `now` from the caller so a
 * server render and the browser agree on the answer.
 */
export function slaState(
  c: { sla_priority: SlaPriority | null; sla_due_at: string | null; status: string },
  respondedAt: string | null,
  now: number
): SlaState | null {
  if (!c.sla_priority || !c.sla_due_at) return null;
  const due = Date.parse(c.sla_due_at);
  if (Number.isNaN(due)) return null;
  if (respondedAt) {
    const at = Date.parse(respondedAt);
    return at <= due
      ? { key: "met", label: "ทันเวลา", tone: "success" }
      : { key: "missed", label: `ช้า ${fmtSpan(at - due)}`, tone: "danger" };
  }
  // Closed with no start time on any job: nothing says when the response came.
  if (c.status === "closed") return { key: "unrecorded", label: "ไม่มีเวลาเริ่มงาน", tone: "muted" };
  return now <= due
    ? { key: "due", label: `เหลือ ${fmtSpan(due - now)}`, tone: due - now < 2 * HOUR ? "warning" : "info" }
    : { key: "overdue", label: `เลยกำหนด ${fmtSpan(now - due)}`, tone: "danger" };
}

/** The earliest start among a case's work orders, or null if none started. */
export function firstStart(jobs: { started_at: string | null }[] | null | undefined): string | null {
  let best: string | null = null;
  for (const j of jobs ?? []) {
    if (j.started_at && (!best || Date.parse(j.started_at) < Date.parse(best))) best = j.started_at;
  }
  return best;
}
