import type { ActivityType } from "@/lib/database.types";
import { bangkokDay, fmtDate, fmtDateTime, fmtTime } from "@/lib/format";

/**
 * The activities technicians are given: a time they have to be somewhere other
 * than a job. Who is on one is in activity_technicians (0053). Everything that
 * reads those bookings (calendar, งานของฉัน, clashes, Site-Duty) asks here.
 */
export const ASSIGNABLE_LABELS = {
  meeting: "ประชุม",
  training: "อบรม",
  exam: "สอบ",
} as const satisfies Partial<Record<ActivityType, string>>;

export type AssignableType = keyof typeof ASSIGNABLE_LABELS;

export const ASSIGNABLE_TYPES = Object.keys(ASSIGNABLE_LABELS) as AssignableType[];

export const isAssignable = (t: ActivityType): t is AssignableType => t in ASSIGNABLE_LABELS;

/** About the technicians on it alone. A meeting may be with a customer as well. */
export const isStaffOnly = (t: ActivityType) => t === "training" || t === "exam";

/** "ประชุม", "อบรม" or "สอบ" for a row read with one of those types. */
export const assignableLabel = (t: unknown) => ASSIGNABLE_LABELS[t as AssignableType] ?? "กิจกรรม";

/** The most days one may cover; longer is a mistyped date. */
export const MAX_ACTIVITY_DAYS = 31;

/** Every Bangkok day it covers, first to last; stops one past the longest allowed. */
export function activityDays(start: string, end: string | null): string[] {
  const first = bangkokDay(start);
  if (!first) return [];
  const last = end ? bangkokDay(end) : first;
  const days = [first];
  while (days[days.length - 1] < last && days.length <= MAX_ACTIVITY_DAYS) {
    const d = new Date(`${days[days.length - 1]}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + 1);
    days.push(d.toISOString().slice(0, 10));
  }
  return days;
}

/** "21-12-2026 09:00–16:00", "21-12-2026 09:00 – 23-12-2026 16:00", or the start alone. */
export function activityWhen(start: string | null, end: string | null): string {
  if (!start) return "ยังไม่กำหนดเวลา";
  // Midnight is a day given without a time.
  if (!end) return fmtTime(start) === "00:00" ? fmtDate(start) : fmtDateTime(start);
  return bangkokDay(start) === bangkokDay(end)
    ? `${fmtDateTime(start)}–${fmtTime(end)}`
    : `${fmtDateTime(start)} – ${fmtDateTime(end)}`;
}
