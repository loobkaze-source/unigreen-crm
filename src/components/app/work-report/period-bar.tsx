"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronLeft, ChevronRight, Loader2 } from "lucide-react";
import { LinkPending, LinkPendingLabel } from "@/components/ui/link-pending";
import { cn } from "@/lib/utils";
import {
  type Period,
  type PeriodUnit,
  MAX_RANGE_DAYS,
  monthOf,
  periodLabel,
  periodQuery,
  shiftPeriod,
  weekOf,
} from "@/lib/report-period";

const UNITS: { value: PeriodUnit; label: string }[] = [
  { value: "week", label: "สัปดาห์" },
  { value: "month", label: "เดือน" },
  { value: "range", label: "กำหนดเอง" },
];

/** Previous / next: a square the height of every other control on the bar. */
const ARROW =
  "inline-flex h-(--control-h) w-(--control-h) shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground active:bg-muted/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

const DATE_FIELD =
  "mt-1 block h-(--control-h) w-full min-w-0 rounded-md border border-input bg-background px-2 text-sm text-foreground focus-visible:border-ring focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

/**
 * Which stretch the report covers: a week (Monday–Sunday), a calendar month,
 * or any range up to a quarter — a pay cycle that runs the 26th to the 25th,
 * say. Everything lives in the URL, so a report can be bookmarked or sent.
 *
 * Every control here loads a whole period on the server, which on site data
 * is long enough for a tap to look ignored and be made again — skipping two
 * weeks. So each one shows that it was taken while its page is on the way.
 */
export function PeriodBar({
  period,
  basePath,
  today,
}: {
  period: Period;
  basePath: string;
  today: string;
}) {
  const router = useRouter();
  const [loadingRange, startRange] = useTransition();
  const [from, setFrom] = useState(period.from);
  const [to, setTo] = useState(period.to);
  const href = (p: Period) => `${basePath}?${periodQuery(p)}`;

  // Switching unit keeps you near where you were: today if it is in view, else the start.
  const anchor = today >= period.from && today <= period.to ? today : period.from;
  const forUnit = (u: PeriodUnit): Period =>
    u === "week" ? weekOf(anchor) : u === "month" ? monthOf(anchor) : { ...period, unit: "range" };
  const current =
    period.unit === "week" ? weekOf(today) : period.unit === "month" ? monthOf(today) : null;

  return (
    <div className="mb-4 flex flex-col gap-3 rounded-lg border border-border bg-card p-3 shadow-sm print:hidden">
      {/* On a phone: the switch (and the way back to today) on one line, the
          arrows across the whole of the next, one under each thumb. From sm
          up it is a single row in reading order. */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="inline-flex shrink-0 rounded-lg border border-border p-0.5">
          {UNITS.map((u) => (
            <Link
              key={u.value}
              href={href(forUnit(u.value))}
              aria-current={period.unit === u.value ? "true" : undefined}
              className={cn(
                // A step under the bar's other controls: the frame around the
                // switch makes up the difference. Tighter sideways on a phone,
                // so the way back to today still fits beside it.
                "inline-flex h-[calc(var(--control-h)-0.25rem)] items-center whitespace-nowrap rounded-md px-2.5 text-sm font-medium transition-colors sm:px-3",
                "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-card",
                period.unit === u.value
                  ? "bg-primary text-primary-foreground active:opacity-90"
                  : "text-muted-foreground hover:bg-muted hover:text-foreground active:bg-muted/70"
              )}
            >
              <LinkPendingLabel>{u.label}</LinkPendingLabel>
            </Link>
          ))}
        </div>
        <div className="order-last flex w-full items-center justify-between gap-1 sm:order-none sm:w-auto sm:justify-start">
          <Link href={href(shiftPeriod(period, -1))} aria-label="ก่อนหน้า" title="ก่อนหน้า" className={ARROW}>
            <LinkPending className="h-5 w-5">
              <ChevronLeft className="h-5 w-5" />
            </LinkPending>
          </Link>
          {/* A week's label is two dates, and between two thumb-sized arrows on
              a 360px phone that is a few pixels more than there is: there it
              goes onto two even lines (still inside the arrows' height)
              instead of running under the next arrow. */}
          <span className="min-w-0 flex-1 text-balance text-center text-sm font-semibold sm:min-w-[10rem] sm:whitespace-nowrap">
            {periodLabel(period)}
          </span>
          <Link href={href(shiftPeriod(period, 1))} aria-label="ถัดไป" title="ถัดไป" className={ARROW}>
            <LinkPending className="h-5 w-5">
              <ChevronRight className="h-5 w-5" />
            </LinkPending>
          </Link>
        </div>
        {current && current.from !== period.from ? (
          <Link
            href={href(current)}
            className="ml-auto inline-flex h-(--control-h) items-center whitespace-nowrap rounded-md px-2 text-sm font-medium text-primary hover:bg-muted active:bg-muted/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:ml-0"
          >
            <LinkPendingLabel>{period.unit === "week" ? "สัปดาห์นี้" : "เดือนนี้"}</LinkPendingLabel>
          </Link>
        ) : null}
      </div>

      {period.unit === "range" ? (
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (from && to) startRange(() => router.push(href({ unit: "range", from, to })));
          }}
        >
          {/* Half the row each on a phone; their own width beside the button
              from sm up. */}
          <label className="min-w-[8.5rem] flex-1 text-xs text-muted-foreground sm:flex-none">
            ตั้งแต่
            <input
              type="date"
              value={from}
              onChange={(e) => setFrom(e.target.value)}
              className={DATE_FIELD}
            />
          </label>
          <label className="min-w-[8.5rem] flex-1 text-xs text-muted-foreground sm:flex-none">
            ถึง
            <input
              type="date"
              value={to}
              onChange={(e) => setTo(e.target.value)}
              className={DATE_FIELD}
            />
          </label>
          <button
            type="submit"
            disabled={loadingRange}
            className="inline-flex h-(--control-h) items-center gap-2 whitespace-nowrap rounded-md bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-primary/90 active:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card disabled:opacity-70"
          >
            {loadingRange ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            ดูรายงาน
          </button>
          <span className="inline-flex h-(--control-h) items-center whitespace-nowrap text-xs text-muted-foreground">
            ไม่เกิน {MAX_RANGE_DAYS} วัน
          </span>
        </form>
      ) : null}
    </div>
  );
}
