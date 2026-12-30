import type { WorkOrderStatus, WorkOrderType } from "@/lib/database.types";

/**
 * แนะนำช่าง: everyone who could take a job on a day, in three groups — ว่าง,
 * มีงานแล้ว, and ลา / ไม่พร้อม — with those who have what it asks for first.
 *
 * It ranks and explains; it does not decide. Many on the roster have no skill
 * or zone written down, so what someone lacks is shown against their name and
 * never takes them off the list. Only having turned this very job down does.
 *
 * Pure: rows in, rows out (type imports only). The dialog runs it again each
 * time the day, zone or needs change, and it can be run on its own.
 */

/** Still waiting for someone to work it: the only jobs a technician is suggested for. */
export const ASSIGNABLE_STATUSES: readonly WorkOrderStatus[] = ["new", "scheduled", "on_hold", "declined"];

/**
 * The skill (technicians.skills) with the same name as a job type. The other
 * types have none; for those, the jobs of the type already done speak instead.
 */
const SKILL_OF: Partial<Record<WorkOrderType, string>> = {
  atg: "ATG",
  pv: "Solar",
  ev: "EV",
  pos: "POS",
  dispenser: "Dispenser",
  submersible_pump: "Pump",
  diaphragm_pump: "Pump",
  water_pump: "Pump",
  electrical: "Elec",
};

/** Days as YYYY-MM-DD, both ends included. */
export type Days = { from: string; to: string };

const overlap = (a: Days, b: Days) => a.from <= b.to && b.from <= a.to;

/** A booking: the days it covers and what the list says about it. */
export type Booked = { days: Days; label: string };

export type SuggestTech = {
  id: string;
  name: string;
  nickname: string | null;
  color: string | null;
  skills: string[];
  certs: string[];
  zones: string[];
  /** Jobs of this type they have led and finished. */
  done: number;
};

export type SuggestData = {
  job: {
    type: WorkOrderType;
    /** The appointment's days, or null without one. */
    days: Days | null;
    /** Null when the site's province cannot be read. */
    region: string | null;
    technicianId: string | null;
  };
  today: string;
  technicians: SuggestTech[];
  /** Other jobs not finished, each with everyone on it; no days without an appointment. */
  jobs: { people: string[]; days: Days | null; label: string }[];
  /** Leave, meetings, courses and exams. */
  away: (Booked & { technicianId: string })[];
  duties: (Booked & { technicianId: string })[];
  /** At home but ready to go: said beside the name, and never in the way. */
  standby: { technicianId: string; days: Days }[];
  holidays: Booked[];
  /** Technicians who have turned this job down: left off the list. */
  declined: string[];
};

export type SuggestFilter = {
  /** YYYY-MM-DD. */
  date: string;
  /** "" for every zone. */
  zone: string;
  /** Skills and certificates asked for. */
  needs: string[];
};

/** Where the list starts: the job's day (today once that has gone by), its zone, its skill. */
export function startingFilter({ job, today, technicians }: SuggestData): SuggestFilter {
  const skill = SKILL_OF[job.type];
  return {
    date: job.days && job.days.to >= today && job.days.from > today ? job.days.from : today,
    zone: job.region ?? "",
    // A skill nobody has been given tells nobody apart.
    needs: skill && technicians.some((t) => t.skills.includes(skill)) ? [skill] : [],
  };
}

/** The days looked at: a job of several days needs someone for all of them. */
export function daysFrom(date: string, job: Days | null): Days {
  if (!job) return { from: date, to: date };
  if (date >= job.from && date <= job.to) return { from: date, to: job.to };
  const length = Date.parse(job.to) - Date.parse(job.from);
  return { from: date, to: new Date(Date.parse(date) + Math.max(0, length)).toISOString().slice(0, 10) };
}

export type Suggestion = SuggestTech & {
  /** Each thing asked for, and whether it is on their record. */
  has: { need: string; ok: boolean }[];
  inZone: boolean;
  /** Other jobs in hand, on any day. */
  open: number;
  /** Their jobs on those days. */
  booked: string[];
  /** Why they cannot go at all; empty when they can. */
  out: string[];
  /** Standing by on one of those days, and nothing keeping them from going. */
  standby: boolean;
  group: "free" | "booked" | "out";
};

export function suggestTechnicians(data: SuggestData, filter: SuggestFilter): Suggestion[] {
  const { job } = data;
  const days = daysFrom(filter.date, job.days);

  const list = data.technicians
    .filter((t) => t.id !== job.technicianId && !data.declined.includes(t.id))
    .map((t): Suggestion => {
      const mine = data.jobs.filter((j) => j.people.includes(t.id));
      const booked = mine.filter((j) => j.days && overlap(j.days, days)).map((j) => j.label);
      const out = [
        // A Site-Duty counts on the appointment's own days too, whichever day
        // is being looked at: they are what the save is refused for.
        ...data.duties
          .filter((d) => d.technicianId === t.id && (overlap(d.days, days) || (job.days && overlap(d.days, job.days))))
          .map((d) => d.label),
        ...data.away.filter((a) => a.technicianId === t.id && overlap(a.days, days)).map((a) => a.label),
      ];
      return {
        ...t,
        has: filter.needs.map((need) => ({ need, ok: t.skills.includes(need) || t.certs.includes(need) })),
        inZone: !filter.zone || t.zones.includes(filter.zone),
        open: mine.length,
        booked,
        out: [...new Set(out)],
        standby: !out.length && data.standby.some((s) => s.technicianId === t.id && overlap(s.days, days)),
        group: out.length ? "out" : booked.length ? "booked" : "free",
      };
    });

  const GROUP = { free: 0, booked: 1, out: 2 };
  const met = (s: Suggestion) => s.has.filter((h) => h.ok).length;
  return list.sort(
    (a, b) =>
      GROUP[a.group] - GROUP[b.group] ||
      Number(b.inZone) - Number(a.inZone) ||
      met(b) - met(a) ||
      // Having done the job before, then the lighter load, then how often.
      Number(b.done > 0) - Number(a.done > 0) ||
      a.booked.length - b.booked.length ||
      a.open - b.open ||
      b.done - a.done ||
      a.name.localeCompare(b.name, "th")
  );
}
