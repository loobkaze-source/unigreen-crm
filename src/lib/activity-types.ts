import type { ActivityType } from "@/lib/database.types";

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
