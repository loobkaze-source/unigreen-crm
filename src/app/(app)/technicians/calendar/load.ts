import type { SupabaseClient } from "@supabase/supabase-js";
import { rows } from "@/lib/data";
import { ASSIGNABLE_TYPES, assignableLabel } from "@/lib/activity-types";
import { bangkokDay, fmtTime } from "@/lib/format";
import { siteDutyLabel, type Stay } from "@/lib/site-duty";
import { statusMeta, woCode } from "../../work-orders/constants";
import type { CalEntry, CalTech, CalTeam, DayOff, Standby } from "./technician-calendar";

/** A to-one embed comes back as an object; the generated types say array. */
const embeddedName = (v: unknown): string | null => {
  const row = Array.isArray(v) ? v[0] : v;
  return (row as { name?: string } | null)?.name ?? null;
};

export type CalendarData = {
  technicians: CalTech[];
  teams: CalTeam[];
  entries: CalEntry[];
  daysOff: DayOff[];
  standby: Standby[];
};

/**
 * Everything the technician calendar draws.
 *
 * A technician is on a job either as its owner (work_orders.technician_id) or
 * as crew (work_order_technicians), and on a meeting,
 * course or exam through activity_technicians. A site-duty (0079) books each technician on it for the
 * days of their own stays. All of these are folded into one list of entries, each
 * carrying the people on it; the browser does the filtering, because the
 * whole of it is a few hundred rows and every filter change would otherwise
 * be a round trip.
 *
 * With `selfId` — ปฏิทินของฉัน — only that technician's own work, leave, stand by and
 * the company holidays are read, so nobody else's bookings reach the phone.
 */
export async function loadCalendarData(
  supabase: SupabaseClient,
  orgId: string,
  selfId?: string
): Promise<CalendarData> {
  // For one person the crew rows come first: they say which other people's
  // jobs this person is also on.
  const crewRows = selfId
    ? rows(
        await supabase
          .from("work_order_technicians")
          .select("work_order_id, technician_id")
          .eq("org_id", orgId)
          .eq("technician_id", selfId)
      )
    : null;

  let woQuery = supabase
    .from("work_orders")
    .select(
      "id, number, report_no, title, status, board_key, scheduled_start, scheduled_end, technician_id, sites(name)"
    )
    .eq("org_id", orgId)
    .not("scheduled_start", "is", null);
  if (selfId) {
    const crewIds = (crewRows ?? []).map((c) => c.work_order_id as string);
    woQuery = woQuery.or(
      [`technician_id.eq.${selfId}`, crewIds.length ? `id.in.(${crewIds.join(",")})` : null]
        .filter(Boolean)
        .join(",")
    );
  }

  let techQuery = supabase
    .from("technicians")
    .select("id, name, nickname, active, color, technician_team_members(team_id)")
    .eq("org_id", orgId)
    .order("name", { ascending: true });
  if (selfId) techQuery = techQuery.eq("id", selfId);

  let attendeeQuery = supabase
    .from("activity_technicians")
    .select("activity_id, technician_id")
    .eq("org_id", orgId);
  if (selfId) attendeeQuery = attendeeQuery.eq("technician_id", selfId);

  let offQuery = supabase
    .from("technician_days_off")
    .select("id, technician_id, start_date, end_date, title")
    .eq("org_id", orgId)
    .order("start_date", { ascending: true });
  // Holidays (no technician) are everyone's; leave is only one's own.
  if (selfId) offQuery = offQuery.or(`technician_id.is.null,technician_id.eq.${selfId}`);

  let standbyQuery = supabase
    .from("technician_standby")
    .select("id, technician_id, start_date, end_date, note")
    .eq("org_id", orgId)
    .order("start_date", { ascending: false })
    .limit(1000);
  if (selfId) standbyQuery = standbyQuery.eq("technician_id", selfId);

  // For one person the join is an inner one: only the duties they are on, and
  // of those only their own row, so nobody else's booking reaches the phone.
  let dutyQuery = supabase
    .from("site_duties")
    .select(
      selfId
        ? "id, project_code, sites(name), site_duty_technicians!inner(technician_id, start_date, end_date)"
        : "id, project_code, sites(name), site_duty_technicians(technician_id, start_date, end_date)"
    )
    .eq("org_id", orgId)
    .order("start_date", { ascending: false })
    .limit(1000);
  if (selfId) dutyQuery = dutyQuery.eq("site_duty_technicians.technician_id", selfId);

  const [techRes, teamsRes, woRes, crewRes, activityRes, attendeesRes, offRes, dutyRes, standbyRes] = await Promise.all([
    techQuery,
    supabase
      .from("technician_teams")
      .select("id, name, position")
      .eq("org_id", orgId)
      .order("position", { ascending: true })
      .order("name", { ascending: true }),
    woQuery,
    crewRows
      ? Promise.resolve(null)
      : supabase
          .from("work_order_technicians")
          .select("work_order_id, technician_id")
          .eq("org_id", orgId),
    supabase
      .from("activities")
      .select("id, type, subject, due_date, end_date, done")
      .eq("org_id", orgId)
      .in("type", ASSIGNABLE_TYPES)
      .not("due_date", "is", null),
    attendeeQuery,
    offQuery,
    dutyQuery,
    standbyQuery,
  ]);
  // Days off are extra: if they cannot be read (say, before their table
  // exists) the calendar still opens, just without them.
  if (offRes.error) console.error("[technicians/calendar] days off:", offRes.error.message);
  const daysOff: DayOff[] = (offRes.error ? [] : offRes.data ?? []).map((d) => ({
    id: d.id as string,
    technicianId: (d.technician_id as string | null) ?? null,
    start: d.start_date as string,
    end: d.end_date as string,
    title: (d.title as string) ?? "",
  }));

  // Read like the days off: without its table the rest still opens.
  if (standbyRes.error) console.error("[technicians/calendar] stand by:", standbyRes.error.message);
  const standby: Standby[] = (standbyRes.error ? [] : standbyRes.data ?? []).map((s) => ({
    id: s.id as string,
    technicianId: s.technician_id as string,
    start: s.start_date as string,
    end: s.end_date as string,
    note: (s.note as string) ?? "",
  }));

  const crewOf = new Map<string, Set<string>>();
  for (const c of crewRows ?? rows(crewRes as never)) {
    const set = crewOf.get(c.work_order_id as string) ?? new Set<string>();
    set.add(c.technician_id as string);
    crewOf.set(c.work_order_id as string, set);
  }
  const attendeesOf = new Map<string, string[]>();
  for (const t of rows(attendeesRes)) {
    const arr = attendeesOf.get(t.activity_id as string) ?? [];
    arr.push(t.technician_id as string);
    attendeesOf.set(t.activity_id as string, arr);
  }

  const entries: CalEntry[] = [];
  for (const w of rows(woRes)) {
    const people = new Set(crewOf.get(w.id as string) ?? []);
    if (w.technician_id) people.add(w.technician_id as string);
    // A job nobody is on belongs to no one's calendar.
    if (!people.size) continue;
    const s = statusMeta(w.status as never);
    const start = bangkokDay(w.scheduled_start as string);
    const code = woCode(w as { number: number | null; report_no: string | null });
    entries.push({
      id: `w-${w.id}`,
      kind: "wo",
      start,
      end: w.scheduled_end ? bangkokDay(w.scheduled_end as string) || start : start,
      startTime: fmtTime(w.scheduled_start as string) || null,
      endTime: w.scheduled_end ? fmtTime(w.scheduled_end as string) || null : null,
      href: `/work-orders/${w.id}`,
      label: `${code} · ${w.title}`,
      statusLabel: s.label,
      tone: s.tone as CalEntry["tone"],
      closed: w.status === "review" || w.status === "completed" || w.status === "cancelled",
      board: (w.board_key as string) ?? null,
      site: embeddedName(w.sites),
      people: [...people],
    });
  }
  for (const a of rows(activityRes)) {
    const people = attendeesOf.get(a.id as string) ?? [];
    if (!people.length) continue;
    const what = assignableLabel(a.type);
    const day = bangkokDay(a.due_date as string);
    // One saved with no end and no time of day sits at midnight: that is all day.
    const at = fmtTime(a.due_date as string);
    entries.push({
      id: `t-${a.id}`,
      kind: "activity",
      start: day,
      end: a.end_date ? bangkokDay(a.end_date as string) : day,
      startTime: at && (at !== "00:00" || a.end_date) ? at : null,
      endTime: a.end_date ? fmtTime(a.end_date as string) : null,
      // The activities page is office-only; a technician's own just shows.
      href: selfId ? null : "/activities",
      label: `${what} · ${a.subject}`,
      statusLabel: a.done ? `${what}แล้ว` : what,
      chip: `${what}:`,
      tone: "primary",
      closed: !!a.done,
      board: null,
      site: null,
      people,
    });
  }

  const today = bangkokDay(new Date());
  type DutyRow = {
    id: string;
    project_code: string;
    sites: unknown;
    site_duty_technicians: Stay[];
  };
  // Read like the days off: without its table the rest still opens.
  if (dutyRes.error) console.error("[technicians/calendar] site-duty:", dutyRes.error.message);
  for (const d of (dutyRes.error ? [] : dutyRes.data ?? []) as unknown as DutyRow[]) {
    // Those there on the same days share an entry.
    const groups = new Map<string, Stay[]>();
    for (const s of d.site_duty_technicians) {
      const key = `${s.start_date}_${s.end_date}`;
      groups.set(key, [...(groups.get(key) ?? []), s]);
    }
    for (const [key, stays] of groups) entries.push({
      id: `d-${d.id}-${key}`,
      kind: "duty",
      start: stays[0].start_date,
      end: stays[0].end_date,
      startTime: null,
      endTime: null,
      // Only a Project Manager can open its page; here it just shows.
      href: null,
      label: siteDutyLabel(d),
      statusLabel: stays[0].end_date < today ? "ออกจากไซต์แล้ว" : "ล็อกคิว",
      tone: stays[0].end_date < today ? "muted" : "danger",
      closed: stays[0].end_date < today,
      board: null,
      site: null,
      people: stays.map((s) => s.technician_id),
    });
  }

  return {
    technicians: rows(techRes).map((t) => ({
      id: t.id as string,
      name: t.name as string,
      nickname: (t.nickname as string) ?? null,
      team_ids: ((t.technician_team_members ?? []) as { team_id: string }[]).map((m) => m.team_id),
      active: !!t.active,
      color: (t.color as string) ?? null,
    })),
    teams: rows(teamsRes).map((t) => ({ id: t.id as string, name: t.name as string })),
    entries,
    daysOff,
    standby,
  };
}
