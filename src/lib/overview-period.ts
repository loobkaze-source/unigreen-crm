import { addMonths, monthOf } from "@/lib/report-period";

/** The periods a dashboard can be read over, as its chips offer them. */
export const PERIODS = [
  { value: "month", label: "เดือนนี้" },
  { value: "last", label: "เดือนก่อน" },
  { value: "3m", label: "3 เดือน" },
  { value: "12m", label: "12 เดือน" },
  { value: "all", label: "ทั้งหมด" },
] as const;
export type PeriodKey = (typeof PERIODS)[number]["value"];

/** Whole months, so a column on a trend is never part of one. Null is all time. */
export function periodRange(p: PeriodKey, today: string): { from: string; to: string } | null {
  if (p === "all") return null;
  if (p === "last") return monthOf(addMonths(monthOf(today).from, -1));
  const { from, to } = monthOf(today);
  return { from: p === "month" ? from : addMonths(from, p === "3m" ? -2 : -11), to };
}
