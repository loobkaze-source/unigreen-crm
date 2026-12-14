/**
 * The stretch of days a work report covers — a week, a month, or any range —
 * as Bangkok calendar days, read from and written back to the URL.
 *
 * Pure: no "@/" imports and nothing from the server, so the period bar in the
 * browser and the page on the server agree on every boundary.
 */

export type PeriodUnit = "week" | "month" | "range";

export type Period = {
  unit: PeriodUnit;
  /** YYYY-MM-DD, both days included. */
  from: string;
  to: string;
};

/**
 * A job whose start and finish are further apart than this — nearly always one
 * that ends the next day — is shown with its times and marked for checking,
 * but its hours are not summed: whether it is an overnight trip or a finish
 * keyed on the wrong day, one of them adds most of a day to a month's total.
 * Days are not affected: an overnight job is one day either way.
 */
export const MAX_JOB_HOURS = 12;
export const LONG_JOB_NOTE = `ช่วงเวลาเกิน ${MAX_JOB_HOURS} ชม. ยังไม่นับรวม รอตรวจสอบ`;

/** The longest custom range — a quarter, so a report stays one sitting's read. */
export const MAX_RANGE_DAYS = 93;

const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;
const MONTH = /^(\d{4})-(\d{2})$/;
const pad = (n: number) => String(n).padStart(2, "0");

/** YYYY-MM-DD ↔ a UTC midnight, so adding days never meets a time zone. */
const toUtc = (d: string) => {
  const m = DAY.exec(d)!;
  return Date.UTC(+m[1], +m[2] - 1, +m[3]);
};
const fromUtc = (t: number) => {
  const d = new Date(t);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
};

/** A real calendar day, or null. */
function validDay(v: string | null | undefined): string | null {
  if (!v || !DAY.test(v)) return null;
  const t = toUtc(v);
  return fromUtc(t) === v ? v : null;
}

export const addDays = (d: string, n: number) => fromUtc(toUtc(d) + n * 86_400_000);
export const daysBetween = (a: string, b: string) => Math.round((toUtc(b) - toUtc(a)) / 86_400_000);
/** The same day of the month n months on; the 31st becomes the month's last day. */
export function addMonths(d: string, n: number): string {
  const [y, m, day] = d.split("-").map(Number);
  const first = new Date(Date.UTC(y, m - 1 + n, 1));
  const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  return fromUtc(Date.UTC(first.getUTCFullYear(), first.getUTCMonth(), Math.min(day, last)));
}
/** 0 = Sunday … 6 = Saturday. */
export const weekday = (d: string) => new Date(toUtc(d)).getUTCDay();

/** Monday to Sunday — the working week, not the calendar's Sunday-first one. */
export function weekOf(day: string): Period {
  const from = addDays(day, -((weekday(day) + 6) % 7));
  return { unit: "week", from, to: addDays(from, 6) };
}

export function monthOf(day: string): Period {
  const [y, m] = day.split("-").map(Number);
  const from = `${y}-${pad(m)}-01`;
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { unit: "month", from, to: `${y}-${pad(m)}-${pad(last)}` };
}

/**
 * The period a URL asks for; this month when it asks for nothing usable.
 *
 * ?unit=month&from=2026-12 · ?unit=week&from=2026-12-15 (any day of the week)
 * · ?unit=range&from=2026-11-26&to=2026-12-25 (e.g. a pay cycle).
 */
export function parsePeriod(
  sp: { [k: string]: string | string[] | undefined },
  today: string
): Period {
  const one = (k: string) => {
    const v = sp[k];
    return Array.isArray(v) ? v[0] : v;
  };
  const unit = one("unit");
  const fromRaw = one("from") ?? "";

  if (unit === "week") return weekOf(validDay(fromRaw) ?? today);
  if (unit === "range") {
    const from = validDay(fromRaw);
    const to = validDay(one("to"));
    if (from && to) {
      const [a, b] = from <= to ? [from, to] : [to, from];
      const end = daysBetween(a, b) >= MAX_RANGE_DAYS ? addDays(a, MAX_RANGE_DAYS - 1) : b;
      return { unit: "range", from: a, to: end };
    }
  }
  const month = MONTH.exec(fromRaw);
  if (month) {
    const day = validDay(`${month[1]}-${month[2]}-01`);
    if (day) return monthOf(day);
  }
  return monthOf(validDay(fromRaw) ?? today);
}

/** The period just before (-1) or after (+1) this one, the same size. */
export function shiftPeriod(p: Period, dir: -1 | 1): Period {
  if (p.unit === "week") return weekOf(addDays(p.from, 7 * dir));
  if (p.unit === "month") return monthOf(dir < 0 ? addDays(p.from, -1) : addDays(p.to, 1));
  // A pay cycle — the 26th to the 25th — steps a month at a time, not by its length in days.
  if (addDays(addMonths(p.from, 1), -1) === p.to) {
    const from = addMonths(p.from, dir);
    return { unit: "range", from, to: addDays(addMonths(from, 1), -1) };
  }
  const len = daysBetween(p.from, p.to) + 1;
  return { unit: "range", from: addDays(p.from, len * dir), to: addDays(p.to, len * dir) };
}

/** The query string that asks for this period. */
export function periodQuery(p: Period): string {
  if (p.unit === "month") return `unit=month&from=${p.from.slice(0, 7)}`;
  if (p.unit === "week") return `unit=week&from=${p.from}`;
  return `unit=range&from=${p.from}&to=${p.to}`;
}

const TH_MONTHS = [
  "มกราคม", "กุมภาพันธ์", "มีนาคม", "เมษายน", "พฤษภาคม", "มิถุนายน",
  "กรกฎาคม", "สิงหาคม", "กันยายน", "ตุลาคม", "พฤศจิกายน", "ธันวาคม",
];
export const TH_WEEKDAYS_SHORT = ["อา.", "จ.", "อ.", "พ.", "พฤ.", "ศ.", "ส."];

/** DD-MM-YYYY, the app's date format. */
export const dmy = (d: string) => `${d.slice(8, 10)}-${d.slice(5, 7)}-${d.slice(0, 4)}`;

/** "ธันวาคม 2026" · "สัปดาห์ 14-12-2026 ถึง 20-12-2026" · "26-11-2026 ถึง 25-12-2026". */
export function periodLabel(p: Period): string {
  if (p.unit === "month") return `${TH_MONTHS[+p.from.slice(5, 7) - 1]} ${p.from.slice(0, 4)}`;
  const span = `${dmy(p.from)} ถึง ${dmy(p.to)}`;
  return p.unit === "week" ? `สัปดาห์ ${span}` : span;
}

/** For a file name: 2026-12 · 2026-12-14_2026-12-20. */
export const periodSlug = (p: Period) =>
  p.unit === "month" ? p.from.slice(0, 7) : `${p.from}_${p.to}`;

/** Every day of the period, in order. */
export function periodDays(p: Period): string[] {
  const out: string[] = [];
  for (let d = p.from; d <= p.to; d = addDays(d, 1)) out.push(d);
  return out;
}

/** The period's edges as instants: its first Bangkok midnight, and the one after its last day. */
export function periodBounds(p: Period): { startIso: string; endIso: string } {
  const at = (d: string) => new Date(`${d}T00:00:00+07:00`).toISOString();
  return { startIso: at(p.from), endIso: at(addDays(p.to, 1)) };
}

/** "7:30" — hours and minutes, the way the service report writes time on a job. */
export const fmtMinutes = (m: number | null) =>
  m == null ? "" : `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}`;
