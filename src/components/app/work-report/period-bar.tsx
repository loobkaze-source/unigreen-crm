"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronLeft, ChevronRight } from "lucide-react";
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

/**
 * Which stretch the report covers: a week (Monday–Sunday), a calendar month,
 * or any range up to a quarter — a pay cycle that runs the 26th to the 25th,
 * say. Everything lives in the URL, so a report can be bookmarked or sent.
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
      <div className="flex flex-wrap items-center gap-2">
        <div className="inline-flex rounded-md border border-border p-0.5">
          {UNITS.map((u) => (
            <Link
              key={u.value}
              href={href(forUnit(u.value))}
              aria-current={period.unit === u.value ? "true" : undefined}
              className={cn(
                "rounded px-3 py-1.5 text-sm font-medium",
                period.unit === u.value
                  ? "bg-primary text-white"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              {u.label}
            </Link>
          ))}
        </div>
        <div className="flex items-center gap-1">
          <Link
            href={href(shiftPeriod(period, -1))}
            aria-label="ก่อนหน้า"
            className="rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <ChevronLeft className="h-5 w-5" />
          </Link>
          <span className="min-w-[10rem] text-center text-sm font-semibold">{periodLabel(period)}</span>
          <Link
            href={href(shiftPeriod(period, 1))}
            aria-label="ถัดไป"
            className="rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <ChevronRight className="h-5 w-5" />
          </Link>
        </div>
        {current && current.from !== period.from ? (
          <Link href={href(current)} className="text-sm text-primary hover:underline">
            {period.unit === "week" ? "สัปดาห์นี้" : "เดือนนี้"}
          </Link>
        ) : null}
      </div>

      {period.unit === "range" ? (
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (from && to) router.push(href({ unit: "range", from, to }));
          }}
        >
          <label className="text-xs text-muted-foreground">
            ตั้งแต่
            <input
              type="date"
              value={from}
              onChange={(e) => setFrom(e.target.value)}
              className="mt-1 block h-9 rounded-md border border-border bg-background px-2 text-sm text-foreground"
            />
          </label>
          <label className="text-xs text-muted-foreground">
            ถึง
            <input
              type="date"
              value={to}
              onChange={(e) => setTo(e.target.value)}
              className="mt-1 block h-9 rounded-md border border-border bg-background px-2 text-sm text-foreground"
            />
          </label>
          <button
            type="submit"
            className="h-9 rounded-md bg-primary px-4 text-sm font-semibold text-white hover:bg-primary/90"
          >
            ดูรายงาน
          </button>
          <span className="text-xs text-muted-foreground">ไม่เกิน {MAX_RANGE_DAYS} วัน</span>
        </form>
      ) : null}
    </div>
  );
}
