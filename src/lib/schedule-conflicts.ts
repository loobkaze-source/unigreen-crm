/**
 * Where a technician is expected to be on a given day.
 *
 * A job and a course (or a meeting, or an exam) are different records and different pages, but a
 * person cannot be at both, so for this purpose they are the same thing: a name,
 * a day, and something they are down for.
 */

import { bangkokDay } from "@/lib/format";
import { siteDutyLabel } from "@/lib/site-duty";
import { ASSIGNABLE_TYPES, activityDays, assignableLabel } from "@/lib/activity-types";

export type Booking = {
  technicianId: string;
  /** YYYY-MM-DD. */
  date: string;
  kind: "job" | "activity" | "duty";
  /** The record it came from, so a warning can point at it. */
  id: string;
  label: string;
  href: string;
};

/** Everything double-booked, keyed both ways so either page can ask. */
export type Conflicts = {
  /** `technicianId|YYYY-MM-DD` → everything they are down for that day. */
  byPerson: Record<string, Booking[]>;
  /** Work order or activity id → the clashes it is part of. */
  byRecord: Record<string, Booking[]>;
};

/**
 * The day, not the hour.
 *
 * Half these records carry no end time — a job is scheduled for Tuesday, a
 * course is a date on a calendar — so an overlap test would be inventing
 * precision the data does not have. Two things on one person on one day is
 * what a dispatcher wants to be told about anyway; they can read the times
 * themselves and decide it is fine.
 */
export function findConflicts(bookings: Booking[]): Conflicts {
  const grouped = new Map<string, Booking[]>();
  for (const b of bookings) {
    if (!b.technicianId || !b.date) continue;
    const key = `${b.technicianId}|${b.date}`;
    if (!grouped.has(key)) grouped.set(key, []);
    grouped.get(key)!.push(b);
  }

  const byPerson: Record<string, Booking[]> = {};
  const byRecord: Record<string, Booking[]> = {};
  for (const [key, list] of grouped) {
    // One person, one thing, one day is not a clash.
    if (list.length < 2) continue;
    byPerson[key] = list;
    for (const b of list) {
      // Once each: two records can meet on several days, or over several people.
      const met = (byRecord[b.id] ??= []);
      for (const x of list) if (x.id !== b.id && !met.some((y) => y.id === x.id)) met.push(x);
    }
  }
  return { byPerson, byRecord };
}

/**
 * The server client exactly as `getSessionContext` hands it over — taken from
 * that function rather than restated, so the two cannot drift. Type-only, so
 * nothing of the server module is pulled in at runtime.
 */
type Db = Awaited<ReturnType<typeof import("@/lib/data").getSessionContext>>["supabase"];

/**
 * Reads every future-facing assignment in the org and returns what clashes.
 *
 * A job counts the technician it is assigned to and everyone on its crew; a
 * meeting, course or exam counts everyone booked on it, and a site-duty everyone on it
 * for each of its days that has a course: a job cannot clash with one, the
 * database refuses that. Jobs closed
 * (review included), cancelled or turned down are left out — a person cannot be double-booked by something that already
 * happened.
 */
export async function loadConflicts(supabase: Db, orgId: string): Promise<Conflicts> {
  const [jobsRes, crewRes, actsRes, attendeesRes, dutyRes] = await Promise.all([
    supabase
      .from("work_orders")
      .select("id, title, number, report_no, technician_id, scheduled_start, status")
      .eq("org_id", orgId)
      .not("scheduled_start", "is", null)
      .not("status", "in", "(review,completed,cancelled,declined)")
      .limit(2000),
    supabase.from("work_order_technicians").select("work_order_id, technician_id").eq("org_id", orgId),
    supabase
      .from("activities")
      .select("id, type, subject, due_date, end_date, done")
      .eq("org_id", orgId)
      .in("type", ASSIGNABLE_TYPES)
      .eq("done", false)
      .not("due_date", "is", null)
      .limit(2000),
    supabase.from("activity_technicians").select("activity_id, technician_id").eq("org_id", orgId),
    supabase
      .from("site_duties")
      .select("id, project_code, start_date, end_date, sites(name), site_duty_technicians(technician_id)")
      .eq("org_id", orgId)
      .limit(1000),
  ]);

  // The Bangkok day — a 06:00 job is not on the previous (UTC) day.
  const day = (t: string | null) => bangkokDay(t);
  const jobs = (jobsRes.data ?? []) as {
    id: string;
    title: string;
    number: number | null;
    report_no: string | null;
    technician_id: string | null;
    scheduled_start: string | null;
  }[];
  const acts = (actsRes.data ?? []) as {
    id: string;
    type: string;
    subject: string;
    due_date: string;
    end_date: string | null;
  }[];

  const jobById = new Map(jobs.map((j) => [j.id, j]));
  const actById = new Map(acts.map((a) => [a.id, a]));
  const bookings: Booking[] = [];

  const jobLabel = (j: (typeof jobs)[number]) =>
    `${j.report_no || (j.number ? `WO-${String(j.number).padStart(4, "0")}` : "ใบงาน")} · ${j.title}`;

  for (const j of jobs) {
    if (!j.technician_id) continue;
    bookings.push({
      technicianId: j.technician_id,
      date: day(j.scheduled_start),
      kind: "job",
      id: j.id,
      label: jobLabel(j),
      href: `/work-orders/${j.id}`,
    });
  }
  for (const c of (crewRes.data ?? []) as { work_order_id: string; technician_id: string }[]) {
    const j = jobById.get(c.work_order_id);
    // The assigned technician is often on the crew as well; one booking each.
    if (!j || j.technician_id === c.technician_id) continue;
    bookings.push({
      technicianId: c.technician_id,
      date: day(j.scheduled_start),
      kind: "job",
      id: j.id,
      label: jobLabel(j),
      href: `/work-orders/${j.id}`,
    });
  }
  for (const a of (attendeesRes.data ?? []) as { activity_id: string; technician_id: string }[]) {
    const act = actById.get(a.activity_id);
    if (!act) continue;
    for (const date of activityDays(act.due_date, act.end_date)) {
      bookings.push({
        technicianId: a.technician_id,
        date,
        kind: "activity",
        id: act.id,
        label: `${assignableLabel(act.type)} · ${act.subject}`,
        href: "/activities",
      });
    }
  }

  // Only on days the person is down for something else as well: a duty runs for
  // weeks, and by itself is no clash.
  const others = [...bookings];
  for (const d of dutyRes.data ?? []) {
    const crew = new Set((d.site_duty_technicians as { technician_id: string }[]).map((t) => t.technician_id));
    const seen = new Set<string>();
    for (const b of others) {
      const key = `${b.technicianId}|${b.date}`;
      if (!crew.has(b.technicianId) || seen.has(key)) continue;
      if (b.date < (d.start_date as string) || b.date > (d.end_date as string)) continue;
      seen.add(key);
      bookings.push({
        technicianId: b.technicianId,
        date: b.date,
        kind: "duty",
        id: d.id as string,
        label: siteDutyLabel(d),
        href: "/technicians/calendar",
      });
    }
  }

  return findConflicts(bookings);
}
