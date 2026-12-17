/**
 * รายงานการทำงานของช่าง — what each technician did over a period, for claiming
 * เบี้ยเลี้ยง and for their evaluation. One loader and one builder, used by the
 * technician's own page and the admin's, so the two can never count differently.
 *
 * Which jobs are a technician's: the ones they own (work_orders.technician_id)
 * and the ones they were crew on (work_order_technicians). The owner is almost
 * never in the crew table, so either source alone misses work.
 *
 * Which day a job falls on: when the work actually started, else its
 * appointment. Not completed_at — imports stamped that in bulk (fifty jobs
 * "completed" on one evening), so it says when a row was written, not when
 * anyone was on site. Cancelled jobs, and jobs with neither date, are left out.
 * A job that runs overnight is one day, the day it started — the company does
 * not count a night away as two days (confirmed 15 Dec 2026).
 *
 * Amounts in baht are not worked out here: the system holds no allowance rate.
 * The report gives the facts a rate is applied to — days, jobs, hours, sites.
 */

import { fetchAll, rows } from "@/lib/data";
import { bangkokDay } from "@/lib/format";
import type { SessionContext } from "@/lib/data";
import {
  type Period,
  MAX_JOB_HOURS,
  periodBounds,
  periodDays,
  weekday,
} from "@/lib/report-period";

type Supabase = SessionContext["supabase"];

const MAX_JOB_MINUTES = MAX_JOB_HOURS * 60;

const JOB_SELECT =
  "id, number, report_no, title, type, status, priority, job_class, technician_id, " +
  "scheduled_start, started_at, finished_at, mileage_start, mileage_end, " +
  "companies(name), sites(name)";

type JobRow = {
  id: string;
  number: number | null;
  report_no: string | null;
  title: string;
  type: string;
  status: string;
  priority: string;
  job_class: string | null;
  technician_id: string | null;
  scheduled_start: string | null;
  started_at: string | null;
  finished_at: string | null;
  mileage_start: number | null;
  mileage_end: number | null;
  companies: { name: string } | null;
  sites: { name: string } | null;
};

export type ReportTech = {
  id: string;
  name: string;
  nickname: string | null;
  active: boolean;
  team_id: string | null;
};

type ResponseRow = { technician_id: string; response: "accepted" | "declined" };
type DayOffRow = { technician_id: string | null; start_date: string; end_date: string; title: string };

/** Everything in the org a period's reports are built from. */
export type PeriodData = {
  period: Period;
  techs: ReportTech[];
  jobs: JobRow[];
  /** work_order_id → technician ids on its crew. */
  crew: Map<string, string[]>;
  responses: ResponseRow[];
  daysOff: DayOffRow[];
};

/** Quoted, so the colons and dots of a timestamp survive PostgREST's or=(…). */
const q = (v: string) => `"${v}"`;

export async function loadPeriodData(
  supabase: Supabase,
  orgId: string,
  period: Period
): Promise<PeriodData> {
  const { startIso, endIso } = periodBounds(period);
  const inPeriod =
    `and(started_at.gte.${q(startIso)},started_at.lt.${q(endIso)}),` +
    `and(started_at.is.null,scheduled_start.gte.${q(startIso)},scheduled_start.lt.${q(endIso)})`;

  const [jobs, techRes, responses, dayOffRes] = await Promise.all([
    fetchAll<JobRow>(
      () =>
        supabase
          .from("work_orders")
          .select(JOB_SELECT)
          .eq("org_id", orgId)
          .neq("status", "cancelled")
          .or(inPeriod)
          .order("id") as never
    ),
    supabase
      .from("technicians")
      .select("id, name, nickname, active, team_id")
      .eq("org_id", orgId)
      .order("name"),
    fetchAll<ResponseRow>(
      () =>
        supabase
          .from("work_order_responses")
          .select("technician_id, response")
          .eq("org_id", orgId)
          .gte("created_at", startIso)
          .lt("created_at", endIso)
          .order("id") as never
    ),
    supabase
      .from("technician_days_off")
      .select("technician_id, start_date, end_date, title")
      .eq("org_id", orgId)
      .lte("start_date", period.to)
      .gte("end_date", period.from),
  ]);

  // The crews of exactly these jobs, a slice of ids at a time so the URL stays short.
  const crew = new Map<string, string[]>();
  const ids = jobs.map((j) => j.id);
  const CHUNK = 150;
  const chunks: string[][] = [];
  for (let i = 0; i < ids.length; i += CHUNK) chunks.push(ids.slice(i, i + CHUNK));
  const crewPages = await Promise.all(
    chunks.map((slice) =>
      supabase
        .from("work_order_technicians")
        .select("work_order_id, technician_id")
        .eq("org_id", orgId)
        .in("work_order_id", slice)
    )
  );
  for (const res of crewPages) {
    for (const r of rows<{ work_order_id: string; technician_id: string }>(res)) {
      const list = crew.get(r.work_order_id) ?? [];
      if (!list.includes(r.technician_id)) list.push(r.technician_id);
      crew.set(r.work_order_id, list);
    }
  }

  return {
    period,
    techs: rows<ReportTech>(techRes),
    jobs,
    crew,
    responses,
    daysOff: rows<DayOffRow>(dayOffRes),
  };
}

// ---------------------------------------------------------------------------

export type ReportJob = {
  id: string;
  /** SER-… or WO-…, as woCode gives it (worked out by the view). */
  number: number | null;
  report_no: string | null;
  title: string;
  type: string;
  status: string;
  jobClass: string | null;
  urgent: boolean;
  /** "lead" = the job is theirs; "helper" = they were crew on someone else's. */
  role: "lead" | "helper";
  company: string | null;
  site: string | null;
  /** YYYY-MM-DD, Bangkok — the day it counts on. */
  day: string;
  startedAt: string | null;
  finishedAt: string | null;
  scheduledStart: string | null;
  /** Time on the job; null when a time is missing or longer than MAX_JOB_HOURS. */
  minutes: number | null;
  /** Start and finish are both there but span more than MAX_JOB_HOURS: shown, not summed. */
  suspectTime: boolean;
  km: number | null;
  /** Everyone else on the job, by nickname. */
  others: string[];
};

export type ReportDay = {
  day: string;
  /** What the day is marked as on the calendar for them (holiday, leave), if anything. */
  dayOff: string | null;
  weekend: boolean;
  jobs: ReportJob[];
  minutes: number;
};

export type ReportSummary = {
  daysWorked: number;
  weekendDaysWorked: number;
  /** Days they worked although the calendar has them off. */
  dayOffDaysWorked: number;
  /** Days in the period the calendar has them off. */
  daysOff: number;
  jobs: number;
  completed: number;
  unfinished: number;
  lead: number;
  helper: number;
  cm: number;
  pm: number;
  urgent: number;
  minutes: number;
  timedJobs: number;
  suspectTimeJobs: number;
  /** Jobs that finish on a later day than they start — overnight trips, or a mistyped finish. */
  overnightJobs: number;
  /** Null when no job in the period has both odometer readings. */
  km: number | null;
  accepted: number;
  declined: number;
};

export type TechReport = {
  tech: ReportTech;
  days: ReportDay[];
  summary: ReportSummary;
};

/**
 * Time on site over a day's jobs, each stretch counted once. A technician
 * regularly has two jobs open over the same hours — two machines at one
 * station, or the same trip keyed against both — and adding the jobs up would
 * pay those hours twice.
 */
function onSiteMinutes(jobs: ReportJob[]): number {
  const spans = jobs
    .filter((j) => j.minutes != null && j.startedAt)
    .map((j) => {
      const a = Date.parse(j.startedAt!);
      return [a, a + j.minutes! * 60_000] as const;
    })
    .sort((x, y) => x[0] - y[0]);
  let total = 0;
  let end = -Infinity;
  for (const [a, b] of spans) {
    if (b <= end) continue;
    total += b - Math.max(a, end);
    end = b;
  }
  return Math.round(total / 60_000);
}

const techLabel = (t: ReportTech | undefined) => (t ? t.nickname || t.name : "—");

/** One technician's report out of the period's data. Pure. */
export function buildTechReport(tech: ReportTech, data: PeriodData): TechReport {
  const byId = new Map(data.techs.map((t) => [t.id, t]));

  // What the calendar says about each day of the period, for them.
  const offTitle = new Map<string, string>();
  for (const o of data.daysOff) {
    if (o.technician_id && o.technician_id !== tech.id) continue;
    for (const d of periodDays(data.period)) {
      if (d >= o.start_date && d <= o.end_date && !offTitle.has(d)) offTitle.set(d, o.title);
    }
  }

  const jobs: ReportJob[] = [];
  for (const j of data.jobs) {
    const crew = data.crew.get(j.id) ?? [];
    const lead = j.technician_id === tech.id;
    if (!lead && !crew.includes(tech.id)) continue;
    const day = bangkokDay(j.started_at ?? j.scheduled_start);
    if (!day || day < data.period.from || day > data.period.to) continue;

    let minutes: number | null = null;
    let suspectTime = false;
    if (j.started_at && j.finished_at) {
      const m = Math.round((Date.parse(j.finished_at) - Date.parse(j.started_at)) / 60_000);
      if (m >= 0 && m <= MAX_JOB_MINUTES) minutes = m;
      else suspectTime = true;
    }
    const km =
      j.mileage_start != null && j.mileage_end != null && j.mileage_end >= j.mileage_start
        ? j.mileage_end - j.mileage_start
        : null;

    const others = [j.technician_id, ...crew]
      .filter((id): id is string => !!id && id !== tech.id)
      .filter((id, i, all) => all.indexOf(id) === i)
      .map((id) => techLabel(byId.get(id)));

    jobs.push({
      id: j.id,
      number: j.number,
      report_no: j.report_no,
      title: j.title,
      type: j.type,
      status: j.status,
      jobClass: j.job_class,
      urgent: j.priority === "urgent",
      role: lead ? "lead" : "helper",
      company: j.companies?.name ?? null,
      site: j.sites?.name ?? null,
      day,
      startedAt: j.started_at,
      finishedAt: j.finished_at,
      scheduledStart: j.scheduled_start,
      minutes,
      suspectTime,
      km,
      others,
    });
  }
  jobs.sort((a, b) =>
    (a.startedAt ?? a.scheduledStart ?? "").localeCompare(b.startedAt ?? b.scheduledStart ?? "")
  );

  const dayMap = new Map<string, ReportJob[]>();
  for (const j of jobs) dayMap.set(j.day, [...(dayMap.get(j.day) ?? []), j]);
  const days: ReportDay[] = [...dayMap.keys()].sort().map((day) => {
    const list = dayMap.get(day)!;
    const wd = weekday(day);
    return {
      day,
      dayOff: offTitle.get(day) ?? null,
      weekend: wd === 0 || wd === 6,
      jobs: list,
      minutes: onSiteMinutes(list),
    };
  });

  const kmJobs = jobs.filter((j) => j.km != null);
  const mine = data.responses.filter((r) => r.technician_id === tech.id);

  return {
    tech,
    days,
    summary: {
      daysWorked: days.length,
      weekendDaysWorked: days.filter((d) => d.weekend).length,
      dayOffDaysWorked: days.filter((d) => d.dayOff).length,
      daysOff: offTitle.size,
      jobs: jobs.length,
      // Closed on site (ตรวจสอบ) is work done, whether or not signed off yet.
      completed: jobs.filter((j) => j.status === "completed" || j.status === "review").length,
      unfinished: jobs.filter((j) => j.status !== "completed" && j.status !== "review").length,
      lead: jobs.filter((j) => j.role === "lead").length,
      helper: jobs.filter((j) => j.role === "helper").length,
      cm: jobs.filter((j) => j.jobClass === "CM").length,
      pm: jobs.filter((j) => j.jobClass === "PM").length,
      urgent: jobs.filter((j) => j.urgent).length,
      minutes: days.reduce((s, d) => s + d.minutes, 0),
      timedJobs: jobs.filter((j) => j.minutes != null).length,
      suspectTimeJobs: jobs.filter((j) => j.suspectTime).length,
      overnightJobs: jobs.filter(
        (j) => j.startedAt && j.finishedAt && bangkokDay(j.finishedAt) > bangkokDay(j.startedAt)
      ).length,
      km: kmJobs.length ? kmJobs.reduce((s, j) => s + (j.km ?? 0), 0) : null,
      accepted: mine.filter((r) => r.response === "accepted").length,
      declined: mine.filter((r) => r.response === "declined").length,
    },
  };
}
