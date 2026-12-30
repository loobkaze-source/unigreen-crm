import { fetchAll, rows, type SessionContext } from "@/lib/data";
import { SERVICE_BOARDS } from "@/lib/departments";
import { bangkokDay, fmtTime } from "@/lib/format";
import { ASSIGNABLE_TYPES, activityDays, assignableLabel } from "@/lib/activity-types";
import { SLA_JOB_COLUMNS, runningSla, type SlaJob } from "@/lib/sla";
import { splitSiteName } from "@/lib/site-name";
import { techColor } from "@/lib/technician-colors";
import type { SlaPriority, WorkOrderStatus } from "@/lib/database.types";
import { WORK_DONE, seekingTech, woCode } from "../(app)/work-orders/constants";

/** How long a case counts as new: long enough to outlast a dropped connection. */
const RECENT_MS = 3 * 3600_000;
/** How far ahead a job without a technician is worth a place on the wall. */
const SEEKING_DAYS = 7;

/**
 * Cases with work still to be done. ตรวจสอบ, ทำใบเสนอราคา and วางบิล are left off the wall on
 * purpose: they wait on the office, not on a technician.
 */
const OPEN_CASES = ["open", "in_progress", "on_hold"];
/** Work still to do on site. ตรวจสอบ is not: the technician has finished. */
const OPEN_JOBS = ["new", "scheduled", "declined", "in_progress", "on_hold"];

export type TvPerson = { id: string; name: string; color: string };

export type TvSla = {
  id: string;
  code: string;
  subject: string;
  site: string | null;
  priority: SlaPriority;
  due: string;
  people: TvPerson[];
};

/** A job nobody has taken yet: หาช่าง. */
export type TvSeek = {
  id: string;
  code: string;
  title: string;
  site: string | null;
  /** The Bangkok day it is booked for; null when it has none. */
  day: string | null;
  time: string | null;
  urgent: boolean;
  /** Its technician turned it down. */
  declined: boolean;
  /** Whoever it was offered to and has yet to answer. */
  people: TvPerson[];
};

export type TvRank = TvPerson & { rank: number; n: number };

export type TvTechState = "working" | "duty" | "off" | "activity" | "booked" | "done" | "standby" | "free";
export type TvTech = TvPerson & { state: TvTechState; detail: string | null; /** Of the site in `detail`. */ gsdId?: string };

export type TvData = {
  /** When this was read, ISO. */
  at: string;
  today: string;
  board: string | null;
  holiday: string | null;
  /**
   * Open cases created in the last few hours: one the screen has not seen is
   * announced. By creation, so a case sent back from ตรวจสอบ is not called new.
   */
  recentCases: { id: string; code: string; site: string | null }[];
  sla: TvSla[];
  seeking: TvSeek[];
  /** Jobs finished on site this month, by technician, most first. */
  leaders: TvRank[];
  techs: TvTech[];
};

/** A to-one embed comes back as an object; the generated types say array. */
const one = <T,>(v: unknown): T | null => ((Array.isArray(v) ? v[0] : v) as T | undefined) ?? null;

const addDays = (day: string, n: number) => {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

type CaseRow = {
  id: string;
  code: string | null;
  number: number | null;
  subject: string;
  status: string;
  sla_priority: SlaPriority | null;
  sla_due_at: string | null;
  created_at: string;
  sites: unknown;
  work_orders: (SlaJob & { technician_id: string | null })[] | null;
};
type JobRow = {
  id: string;
  number: number | null;
  report_no: string | null;
  title: string;
  status: WorkOrderStatus;
  board_key: string | null;
  technician_id: string | null;
  accepted_at: string | null;
  priority: string | null;
  scheduled_start: string | null;
  scheduled_end: string | null;
  finished_at: string | null;
  sites: unknown;
  work_order_technicians: { technician_id: string }[] | null;
};

const JOB_COLUMNS =
  "id, number, report_no, title, status, board_key, technician_id, accepted_at, priority, scheduled_start, scheduled_end, finished_at, sites(name), work_order_technicians(technician_id)";

/**
 * Everything the wall screen shows, in one read. Only what is drawn leaves the
 * server: no address, phone number, contact or price is ever selected.
 *
 * `board` narrows cases and jobs to one service board. The technicians are
 * always judged by all their work: one busy for UNG is not free for SER.
 */
export async function loadTv(
  supabase: SessionContext["supabase"],
  orgId: string,
  board: string | null,
  now: Date
): Promise<TvData> {
  const today = bangkokDay(now);
  const boards: string[] = board ? [board] : SERVICE_BOARDS.map((b) => b.value);
  const monthStart = `${today.slice(0, 7)}-01`;


  const [caseRows, openJobs, finishedJobs, techRes, offRes, standbyRes, dutyRes, activityRes] = await Promise.all([
    fetchAll<CaseRow>(
      () =>
        supabase
          .from("cases")
          .select(
            `id, code, number, subject, status, sla_priority, sla_due_at, created_at, sites(name), work_orders(technician_id, ${SLA_JOB_COLUMNS})`
          )
          .eq("org_id", orgId)
          .in("dept_code", boards)
          .in("status", OPEN_CASES)
          .order("id") as never
    ),
    fetchAll<JobRow>(
      () =>
        supabase
          .from("work_orders")
          .select(JOB_COLUMNS)
          .eq("org_id", orgId)
          .in("status", OPEN_JOBS)
          .order("id") as never
    ),
    // By the time the work ended on site. completed_at is when the office
    // signed it off, which is done in batches: 85 old jobs landed on one day.
    fetchAll<JobRow>(
      () =>
        supabase
          .from("work_orders")
          .select(JOB_COLUMNS)
          .eq("org_id", orgId)
          .in("status", WORK_DONE)
          .gte("finished_at", `${monthStart}T00:00:00+07:00`)
          .order("id") as never
    ),
    supabase
      .from("technicians")
      .select("id, name, nickname, color")
      .eq("org_id", orgId)
      .eq("active", true)
      .order("name"),
    supabase
      .from("technician_days_off")
      .select("technician_id, title")
      .eq("org_id", orgId)
      .lte("start_date", today)
      .gte("end_date", today),
    supabase
      .from("technician_standby")
      .select("technician_id, note")
      .eq("org_id", orgId)
      .lte("start_date", today)
      .gte("end_date", today),
    // "*" on the people: their own dates only exist from migration 0084 on,
    // and naming a column that is not there yet would fail the whole read.
    supabase
      .from("site_duties")
      .select("project_code, sites(name), site_duty_technicians(*)")
      .eq("org_id", orgId)
      .lte("start_date", today)
      .gte("end_date", today),
    supabase
      .from("activities")
      .select("type, subject, due_date, end_date, activity_technicians(technician_id)")
      .eq("org_id", orgId)
      .in("type", ASSIGNABLE_TYPES)
      .eq("done", false)
      .gte("due_date", `${addDays(today, -31)}T00:00:00+07:00`)
      .lt("due_date", `${addDays(today, 1)}T00:00:00+07:00`),
  ]);

  // --- People ---------------------------------------------------------------
  const people = new Map<string, TvPerson>(
    rows(techRes).map((t) => [
      t.id as string,
      {
        id: t.id as string,
        name: ((t.nickname as string | null) || (t.name as string)).trim(),
        color: techColor({ id: t.id as string, color: t.color as string | null }),
      },
    ])
  );
  /** The lead first, then the crew, nobody twice. */
  const on = (j: JobRow) =>
    [...new Set([j.technician_id, ...(j.work_order_technicians ?? []).map((c) => c.technician_id)])].flatMap(
      (id) => (id && people.get(id)) || []
    );
  const siteName = (v: unknown) => one<{ name: string | null }>(v)?.name ?? null;

  // --- Jobs -----------------------------------------------------------------
  const mine = (j: JobRow) => !!j.board_key && boards.includes(j.board_key);
  const start = (j: JobRow) => (j.scheduled_start ? bangkokDay(j.scheduled_start) : null);
  const end = (j: JobRow) => {
    const s = start(j);
    const e = j.scheduled_end ? bangkokDay(j.scheduled_end) : null;
    return s && e && e > s ? e : s;
  };
  const isToday = (j: JobRow) => {
    const s = start(j);
    return !!s && s <= today && (end(j) as string) >= today;
  };
  const finishedToday = finishedJobs.filter((j) => bangkokDay(j.finished_at) === today);
  const horizon = addDays(today, SEEKING_DAYS);
  const seeking = openJobs
    .filter((j) => mine(j) && seekingTech(j) && (start(j) ?? today) <= horizon)
    .map((j): TvSeek => {
      const at = fmtTime(j.scheduled_start);
      return {
        id: j.id,
        code: woCode(j),
        title: j.title,
        site: siteName(j.sites),
        day: start(j),
        time: at && at !== "00:00" ? at : null,
        urgent: j.priority === "urgent",
        declined: j.status === "declined",
        people: j.status === "declined" ? [] : on(j),
      };
    })
    // The soonest first; one with no day yet is wanted now.
    .sort(
      (a, b) =>
        (a.day ?? today).localeCompare(b.day ?? today) ||
        Number(b.urgent) - Number(a.urgent) ||
        Number(b.declined) - Number(a.declined) ||
        (a.time ?? "99").localeCompare(b.time ?? "99") ||
        a.code.localeCompare(b.code)
    );

  // Everyone on a job finished it, so the lead and each of the crew get it.
  const tally = new Map<string, number>();
  for (const j of finishedJobs.filter(mine)) {
    const d = bangkokDay(j.finished_at);
    if (d < monthStart || d > today) continue;
    for (const p of on(j)) tally.set(p.id, (tally.get(p.id) ?? 0) + 1);
  }
  const leaders = [...tally]
    .map(([id, n]) => ({ ...(people.get(id) as TvPerson), n }))
    .sort((a, b) => b.n - a.n || a.name.localeCompare(b.name, "th"))
    // The same count is the same place: 1, 2, 2, 4.
    .map((t, _, all): TvRank => ({ ...t, rank: all.findIndex((o) => o.n === t.n) + 1 }));

  // --- Cases ----------------------------------------------------------------
  const caseCode = (c: CaseRow) => c.code ?? (c.number == null ? "เคส" : `#${c.number}`);
  const sla = caseRows
    .flatMap((c): TvSla[] => {
      const s = runningSla(c);
      if (!s) return [];
      const ids = [
        ...new Set((c.work_orders ?? []).filter((w) => w.status !== "cancelled" && w.status !== "declined").map((w) => w.technician_id)),
      ];
      return [
        {
          id: c.id,
          code: caseCode(c),
          subject: c.subject,
          site: siteName(c.sites),
          priority: s.sla_priority,
          due: s.sla_due_at,
          people: ids.flatMap((id) => (id && people.get(id)) || []),
        },
      ];
    })
    .sort((a, b) => Date.parse(a.due) - Date.parse(b.due));

  // --- Where each technician is ----------------------------------------------
  // Leave, site-duty and meetings are extras: if one cannot be read the screen
  // still runs without it.
  const extra = (what: string, res: { data: unknown; error: { message: string } | null }) => {
    if (res.error) console.error(`[tv] ${what}:`, res.error.message);
    return (res.error ? [] : (res.data ?? [])) as Record<string, unknown>[];
  };
  const state = new Map<string, Pick<TvTech, "state" | "detail" | "gsdId">>();
  // First one in wins, so these run from the strongest claim to the weakest.
  const put = (id: string, s: TvTechState, detail: string | null, gsdId?: string) => {
    if (!state.has(id)) state.set(id, { state: s, detail, gsdId });
  };
  const putAll = (list: JobRow[], s: TvTechState) => {
    for (const j of list) {
      const stored = siteName(j.sites);
      const site = stored ? splitSiteName(stored) : null;
      for (const p of on(j)) put(p.id, s, site?.name ?? j.title, site?.gsdId);
    }
  };
  putAll(openJobs.filter((j) => j.status === "in_progress"), "working");
  for (const d of extra("site-duty", dutyRes)) {
    const site = splitSiteName(siteName(d.sites) ?? "");
    const label = [d.project_code, site.name].filter(Boolean).join(" · ");
    for (const s of (d.site_duty_technicians ?? []) as { technician_id: string; start_date?: string; end_date?: string }[]) {
      if ((s.start_date ?? today) <= today && (s.end_date ?? today) >= today) put(s.technician_id, "duty", label, site.gsdId);
    }
  }
  const off = extra("days off", offRes);
  for (const o of off) if (o.technician_id) put(o.technician_id as string, "off", (o.title as string) || null);
  for (const a of extra("activities", activityRes)) {
    if (!activityDays(a.due_date as string, a.end_date as string | null).includes(today)) continue;
    for (const t of (a.activity_technicians ?? []) as { technician_id: string }[])
      put(t.technician_id, "activity", `${assignableLabel(a.type)} · ${a.subject}`);
  }
  putAll(
    openJobs
      .filter((j) => isToday(j) && j.status !== "declined")
      .sort((a, b) => (a.scheduled_start ?? "").localeCompare(b.scheduled_start ?? "")),
    "booked"
  );
  putAll(finishedToday, "done");
  // Last, so it only stands in for ว่าง, or for หยุด on a company holiday.
  for (const s of extra("stand by", standbyRes)) put(s.technician_id as string, "standby", (s.note as string) || null);
  const holiday = off.find((o) => !o.technician_id);

  return {
    at: now.toISOString(),
    today,
    board,
    holiday: holiday ? (holiday.title as string) || "วันหยุดบริษัท" : null,
    recentCases: caseRows
      .filter((c) => now.getTime() - Date.parse(c.created_at) < RECENT_MS)
      .map((c) => ({ id: c.id, code: caseCode(c), site: siteName(c.sites) })),
    sla,
    seeking,
    leaders,
    techs: [...people.values()].map((p) => ({
      ...p,
      ...(state.get(p.id) ?? { state: holiday ? ("off" as const) : ("free" as const), detail: null }),
    })),
  };
}

/** The board named in ?board=, or null for all of them. */
export const parseBoard = (v: unknown): string | null =>
  SERVICE_BOARDS.find((b) => typeof v === "string" && b.value === v.toUpperCase())?.value ?? null;
