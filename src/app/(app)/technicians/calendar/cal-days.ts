import { MAX_DUTY_DAYS } from "@/lib/site-duty";
import type { CalEntry, CalTech } from "./technician-calendar";

/** "Solar A, EV", or "" for someone in no team. */
export const teamNames = (t: CalTech, names: Map<string, string>) =>
  t.team_ids
    .map((id) => names.get(id))
    .filter(Boolean)
    .join(", ");
/** A booking longer than this is cut short — a typo'd end date must not paint a year. */
const MAX_SPAN_DAYS = 31;

const nextDay = (ymd: string) => {
  const [y, m, d] = ymd.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);
};
/** Every day a booking covers, first to last. */
export function spanDays(start: string, end: string, max = MAX_SPAN_DAYS): string[] {
  if (!start) return [];
  const days = [start];
  let d = start;
  while (end > d && days.length < max) {
    d = nextDay(d);
    days.push(d);
  }
  return days;
}
/** An entry's days. A site-duty really does run for months, and is drawn whole. */
export const entryDays = (e: Pick<CalEntry, "kind" | "start" | "end">) =>
  spanDays(e.start, e.end, e.kind === "duty" ? MAX_DUTY_DAYS : MAX_SPAN_DAYS);
export const shortName = (t: CalTech) => t.nickname || t.name;
