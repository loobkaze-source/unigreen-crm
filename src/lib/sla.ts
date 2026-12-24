import type { SlaPriority, WorkOrderPriority } from "@/lib/database.types";
import { isCaseClosed } from "@/lib/case-status";

type Tone = "default" | "primary" | "success" | "warning" | "danger" | "info" | "muted";

/**
 * Where an EV station is, for its resolution deadline: Bangkok and the five
 * provinces around it, or anywhere else (UGP-POL-SLA-001 §3). Sites carry no
 * province, so the person opening the case picks it; it shapes the proposed
 * due time and is not stored.
 */
export type SlaRegion = "metro" | "upcountry";
export const SLA_REGIONS: { value: SlaRegion; label: string }[] = [
  { value: "metro", label: "กทม./ปริมณฑล" },
  { value: "upcountry", label: "ต่างจังหวัด" },
];

/**
 * The two SLA schemes a case can carry, and what stops each one's clock.
 *
 * - shell — Shell's work-order priorities (ART008 Section V). The promise is a
 *   response: the clock stops when a technician starts work on site.
 * - ev — Unigreen's EV charging station policy (UGP-POL-SLA-001 §4). The
 *   promise is a resolution: the clock stops when the charger is fixed.
 */
export type SlaScheme = "shell" | "ev";
export const SLA_SCHEMES: { value: SlaScheme; label: string }[] = [
  { value: "shell", label: "Shell (ART008)" },
  { value: "ev", label: "สถานีชาร์จ EV (UGP-POL-SLA-001)" },
];

export type SlaLevel = {
  value: SlaPriority;
  scheme: SlaScheme;
  /** What a badge says: "P5", "CAT 1". */
  short: string;
  label: string;
  /** The promise as the document words it, for the picker and the hint. */
  response: string;
  tone: Tone;
  /** The time a new case starts from: hours, or hours by region. */
  due: number | Record<SlaRegion, number>;
};

/**
 * Shell: `response` is the contract's own range. The actual target inside it is
 * set by Shell from the site's Tier and the asset's priority, which the CRM
 * does not hold, so `proposedDue` starts from the tight end of the range and
 * the person opening the case moves the due time if Shell gave them a longer
 * one. A case that shows late too early is a phone call; one that shows on
 * time while it is late is a penalty.
 *
 * P3 is the exception: it starts from 24 hours, not "same day". Shell's eM+
 * portal gives its level 3 jobs 24 hours from creation, and the same-day
 * reading marked evening cases late while eM+ still had them on time. The few
 * same-business-day jobs (eM+ level 2, SBD) need their due time set by hand.
 *
 * EV: the due time is the resolution the policy guarantees. Its response times
 * (30 min / 1 hr / 4 hr) are an internal target the CRM has no timestamp for,
 * so they are shown, not tracked.
 */
export const SLA_PRIORITIES: SlaLevel[] = [
  { value: "P5", scheme: "shell", short: "P5", label: "เหตุฉุกเฉิน / น้ำมันหมดทั้งสถานี", response: "4 ชม.", tone: "danger", due: 4 },
  { value: "P4", scheme: "shell", short: "P4", label: "HSSE — ทำให้ปลอดภัย (Make safe)", response: "4 ชม. / ภายในวัน", tone: "danger", due: 4 },
  { value: "P3", scheme: "shell", short: "P3", label: "อุปกรณ์ใช้งานไม่ได้", response: "ภายในวัน – 24 ชม.", tone: "warning", due: 24 },
  { value: "P2", scheme: "shell", short: "P2", label: "ใช้งานได้ แต่กระทบการขาย", response: "24 ชม. – 5 วัน", tone: "info", due: 24 },
  { value: "P1", scheme: "shell", short: "P1", label: "ความสวยงาม (Look & feel)", response: "5 – 30 วัน", tone: "muted", due: 5 * 24 },
  {
    value: "CAT1",
    scheme: "ev",
    short: "CAT 1",
    label: "หัวชาร์จชำรุดเกิน 50% / เสี่ยงต่อความปลอดภัย",
    response: "ตอบรับ 30 นาที · แก้เสร็จ 24 ชม. กทม./ปริมณฑล, 48 ชม. ต่างจังหวัด",
    tone: "danger",
    due: { metro: 24, upcountry: 48 },
  },
  {
    value: "CAT2",
    scheme: "ev",
    short: "CAT 2",
    label: "หัวชาร์จชำรุดไม่เกิน 50%",
    response: "ตอบรับ 1 ชม. · แก้เสร็จ 48 ชม. กทม./ปริมณฑล, 72 ชม. ต่างจังหวัด",
    tone: "warning",
    due: { metro: 48, upcountry: 72 },
  },
  {
    value: "CAT3",
    scheme: "ev",
    short: "CAT 3",
    label: "ชำรุดส่วนอื่นที่ไม่กระทบการชาร์จ",
    response: "ตอบรับ 4 ชม. · แก้เสร็จ 10 วัน",
    tone: "info",
    due: { metro: 10 * 24, upcountry: 10 * 24 },
  },
];

export const isSlaPriority = (v: unknown): v is SlaPriority =>
  SLA_PRIORITIES.some((p) => p.value === v);

export const slaMeta = (v: SlaPriority | null | undefined) =>
  SLA_PRIORITIES.find((p) => p.value === v) ?? null;

/** True when this level's clock stops at the fix, not at the first start. */
export const slaCountsToFix = (v: SlaPriority | null | undefined) => slaMeta(v)?.scheme === "ev";

/** What the due-time field is called for this level. */
export const slaDueLabel = (v: SlaPriority | null | undefined) =>
  slaCountsToFix(v) ? "ต้องแก้ไขเสร็จภายใน" : "ต้องเข้าหน้างานภายใน";

/** The line under the picker that says what the level promises. */
export function slaHint(v: SlaPriority | null | undefined): string | null {
  const meta = slaMeta(v);
  if (!meta) return null;
  if (meta.scheme === "ev")
    return `ตามนโยบาย UGP-POL-SLA-001 ${meta.short}: ${meta.response} — เหตุที่เสี่ยงต่อความปลอดภัย (อาร์ค ไหม้ ควัน ไฟรั่ว) ให้ใช้ CAT 1 เสมอ แก้กำหนดเวลาได้ถ้ามีเหตุหยุดนับเวลาตามข้อ 7`;
  return `ตามสัญญา ${meta.short}: ${meta.response} — เวลาจริงขึ้นกับ Tier ของไซต์และ Asset Priority ที่ Shell กำหนด แก้กำหนดเวลาได้ถ้า Shell ให้เวลาต่างจากนี้`;
}

const HOUR = 3600_000;

/**
 * The due time a priority proposes, counted from when the case came in.
 *
 * An EV level with no region given takes Bangkok's, the tighter one.
 */
export function proposedDue(
  priority: SlaPriority,
  from: string | Date,
  region: SlaRegion = "metro"
): string | null {
  const meta = slaMeta(priority);
  const start = from instanceof Date ? from : new Date(from);
  if (!meta || Number.isNaN(start.getTime())) return null;
  const hours = typeof meta.due === "number" ? meta.due : meta.due[region];
  return new Date(start.getTime() + hours * HOUR).toISOString();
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

/**
 * A running clock: "22:36:05" (hours:minutes:seconds), "2D 04:12:05" from a
 * day up. Whole seconds, rounded down.
 */
export function fmtClock(ms: number): string {
  const sec = Math.max(0, Math.floor(ms / 1000));
  const d = Math.floor(sec / 86400);
  const pad = (n: number) => String(n).padStart(2, "0");
  const clock = `${pad(Math.floor((sec % 86400) / 3600))}:${pad(Math.floor((sec % 3600) / 60))}:${pad(sec % 60)}`;
  return d > 0 ? `${d}D ${clock}` : clock;
}

export type SlaState = {
  key: "met" | "missed" | "due" | "overdue" | "unrecorded";
  label: string;
  tone: Tone;
};

/**
 * Where a case stands against its SLA.
 *
 * `stoppedAt` is `slaStop`'s answer for the case. Returns null for a
 * case with no SLA, and needs `now` from the caller so a server render and the
 * browser agree on the answer.
 */
export function slaState(
  c: { sla_priority: SlaPriority | null; sla_due_at: string | null; status: string },
  stoppedAt: string | null,
  now: number
): SlaState | null {
  if (!c.sla_priority || !c.sla_due_at) return null;
  const due = Date.parse(c.sla_due_at);
  if (Number.isNaN(due)) return null;
  if (stoppedAt && stoppedAt !== SLA_STOP_UNRECORDED) {
    const at = Date.parse(stoppedAt);
    return at <= due
      ? { key: "met", label: "ทันเวลา", tone: "success" }
      : { key: "missed", label: `ช้า ${fmtSpan(at - due)}`, tone: "danger" };
  }
  // Answered or closed, with nothing on its jobs that says when.
  if (stoppedAt || isCaseClosed(c.status))
    return {
      key: "unrecorded",
      label: slaCountsToFix(c.sla_priority) ? "ไม่มีเวลาแก้ไขเสร็จ" : "ไม่มีเวลาเริ่มงาน",
      tone: "muted",
    };
  return now <= due
    ? { key: "due", label: `เหลือ ${fmtClock(due - now)}`, tone: due - now < 2 * HOUR ? "warning" : "info" }
    : { key: "overdue", label: `เลยกำหนด ${fmtClock(now - due)}`, tone: "danger" };
}

/**
 * What `slaStop` gives for a clock that has stopped at a time nobody recorded.
 * Not a time: check for it before formatting or parsing the answer.
 */
export const SLA_STOP_UNRECORDED = "unrecorded";

/** What `slaStop` reads off a case's work orders. */
export type SlaJob = {
  status?: string | null;
  started_at: string | null;
  finished_at?: string | null;
  completed_at?: string | null;
};

/** The columns to embed as `work_orders(...)` for `slaStop`. */
export const SLA_JOB_COLUMNS = "status, started_at, finished_at, completed_at";

/** The earliest start among a case's work orders, or null if none started. */
export function firstStart(jobs: SlaJob[] | null | undefined): string | null {
  let best: string | null = null;
  for (const j of jobs ?? []) {
    if (j.started_at && (!best || Date.parse(j.started_at) < Date.parse(best))) best = j.started_at;
  }
  return best;
}

const OPEN_JOB = new Set(["new", "scheduled", "declined", "in_progress", "on_hold"]);

/**
 * When the fix landed: the last finish among the case's completed jobs, once
 * no job on it is still open. A first visit that ended with a second one
 * booked has not fixed the charger, so the clock keeps running until that one
 * is done too. Cancelled jobs count for nothing. The service report's finish
 * time is the one on site; the job's completion stamp, when the report has
 * none, is the next best.
 */
export function lastFix(jobs: SlaJob[] | null | undefined): string | null {
  let best: string | null = null;
  for (const j of jobs ?? []) {
    if (j.status && OPEN_JOB.has(j.status)) return null;
    if (j.status !== "completed" && j.status !== "review") continue;
    const at = j.finished_at ?? j.completed_at ?? null;
    if (at && (!best || Date.parse(at) > Date.parse(best))) best = at;
  }
  return best;
}

/**
 * When a case's SLA clock stopped, for the scheme its level belongs to:
 *
 * - Shell — the first start on site. That is the moment a response is
 *   something the customer can see; a job being accepted on a phone is not.
 *   A job that was finished without its start written down was still answered,
 *   so the clock stops there too, as SLA_STOP_UNRECORDED: the closing stamp is
 *   not used in its place, since jobs are often closed hours after the visit.
 * - EV — the fix (see `lastFix`).
 *
 * Null while the clock is still running.
 */
export function slaStop(
  priority: SlaPriority | null | undefined,
  jobs: SlaJob[] | null | undefined
): string | null {
  if (slaCountsToFix(priority)) return lastFix(jobs);
  const visited = (jobs ?? []).some((j) => j.status === "completed" || j.status === "review");
  return firstStart(jobs) ?? (visited ? SLA_STOP_UNRECORDED : null);
}

/** A case's SLA while its clock is still running: what a countdown needs. */
export type RunningSla = { sla_priority: SlaPriority; sla_due_at: string; status: string };

/**
 * The SLA of a job's case if its clock is still running, else null: no SLA, a
 * closed case, or a clock already stopped (another job on the case got there).
 */
export function runningSla(
  c:
    | {
        sla_priority: SlaPriority | null;
        sla_due_at: string | null;
        status: string;
        work_orders?: SlaJob[] | null;
      }
    | null
    | undefined
): RunningSla | null {
  if (!c?.sla_priority || !c.sla_due_at || isCaseClosed(c.status)) return null;
  if (slaStop(c.sla_priority, c.work_orders)) return null;
  return { sla_priority: c.sla_priority, sla_due_at: c.sla_due_at, status: c.status };
}

/**
 * The priority a work order raised on an SLA case starts at, and why.
 *
 * While the case's clock runs, time left decides first: with a quarter of the
 * level's time or under 4 hours to go (or past due), the job is ด่วน whatever
 * the level, because that is when a dispatcher has to drop something else for
 * it. Otherwise the level does: the levels the documents mark most severe are
 * ด่วน, the next สูง, and so on down. A stopped clock (the SLA is met or
 * missed already) leaves only the level.
 *
 * A starting value only: the dispatcher can change it, and editing an existing
 * job never applies it.
 */
export function woPriorityForSla(
  c: { sla_priority: SlaPriority | null; sla_due_at: string | null },
  stoppedAt: string | null,
  now: number
): { priority: WorkOrderPriority; reason: string } | null {
  const meta = slaMeta(c.sla_priority);
  if (!meta) return null;
  const due = c.sla_due_at ? Date.parse(c.sla_due_at) : NaN;
  if (!stoppedAt && !Number.isNaN(due)) {
    const left = due - now;
    const window = typeof meta.due === "number" ? meta.due : meta.due.metro;
    if (left <= Math.max(4, window / 4) * HOUR) {
      return {
        priority: "urgent",
        reason:
          left < 0
            ? `SLA ${meta.short} เลยกำหนด ${fmtSpan(-left)}`
            : `SLA ${meta.short} เหลือ ${fmtSpan(left)}`,
      };
    }
  }
  const byTone: Record<string, WorkOrderPriority> = {
    danger: "urgent",
    warning: "high",
    info: "normal",
    muted: "low",
  };
  return { priority: byTone[meta.tone] ?? "normal", reason: `SLA ${meta.short}` };
}
