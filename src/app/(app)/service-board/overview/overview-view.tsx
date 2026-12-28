"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { ArrowDownWideNarrow, ArrowUpNarrowWide, ChartColumn, Tv, X } from "lucide-react";
import { PageHeader } from "@/components/app/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Chip, ChipRow } from "@/components/ui/chip";
import { Select } from "@/components/ui/select";
import { SERVICE_BOARDS } from "@/lib/departments";
import { addMonths, dmy, monthOf, periodDays } from "@/lib/report-period";
import { REGIONS, regionLabel, regionOf, type Region } from "@/lib/thai-region";
import { cn } from "@/lib/utils";
import { WO_TYPES } from "../../work-orders/constants";
import { TAB_STRIP, tabClass } from "../tab-styles";
import { parseBoardUi, readBoardUiCookie, saveBoardUi } from "../ui-state";
import type { OverviewCase, OverviewJob, OverviewTech } from "./load";

/**
 * Finished and unfinished, the only two colours on the page: they mean the
 * same thing in every chart. Checked for colour-blind separation on the card
 * of each theme; the figures are always printed beside the bars as well.
 */
const DONE = "bg-[#257de0] dark:bg-[#338ced]";
const OPEN = "bg-[#f47230] dark:bg-[#e76624]";

const PERIODS = [
  { value: "month", label: "เดือนนี้" },
  { value: "last", label: "เดือนก่อน" },
  { value: "3m", label: "3 เดือน" },
  { value: "12m", label: "12 เดือน" },
  { value: "all", label: "ทั้งหมด" },
] as const;
type PeriodKey = (typeof PERIODS)[number]["value"];

/** Whole months, so a column on the trend is never part of one. */
function range(p: PeriodKey, today: string): { from: string; to: string } | null {
  if (p === "all") return null;
  if (p === "last") return monthOf(addMonths(monthOf(today).from, -1));
  const { from, to } = monthOf(today);
  return { from: p === "month" ? from : addMonths(from, p === "3m" ? -2 : -11), to };
}

/** A site whose address names no province. Kept in view, never dropped. */
const UNKNOWN = "unknown";
const UNKNOWN_LABEL = "ไม่ระบุพื้นที่";
const OTHER = "other";
type RegionKey = Region | typeof UNKNOWN;

const regionKey = (province: string | null): RegionKey => regionOf(province) ?? UNKNOWN;
const regionName = (r: RegionKey) => (r === UNKNOWN ? UNKNOWN_LABEL : regionLabel(r));
/** Old cases hold free text here; whatever is not a listed type is อื่นๆ. */
const typeKey = (t: string | null) => (WO_TYPES.some((x) => x.value === t) ? (t as string) : OTHER);
const typeName = (k: string) => WO_TYPES.find((x) => x.value === k)?.label ?? "อื่นๆ / ไม่ระบุ";

const TH_MONTH = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];
const monthLabel = (ym: string) => `${TH_MONTH[+ym.slice(5, 7) - 1]} ${ym.slice(2, 4)}`;

const nf = new Intl.NumberFormat("en-US");
const pct = (part: number, whole: number) => (whole ? Math.round((part / whole) * 100) : 0);

type Tally = { key: string; label: string; done: number; open: number };
const total = (t: Tally) => t.done + t.open;

function tally<T>(items: T[], key: (x: T) => string, label: (k: string) => string, done: (x: T) => boolean): Tally[] {
  const m = new Map<string, Tally>();
  for (const x of items) {
    const k = key(x);
    let t = m.get(k);
    if (!t) m.set(k, (t = { key: k, label: label(k), done: 0, open: 0 }));
    if (done(x)) t.done++;
    else t.open++;
  }
  return [...m.values()].sort((a, b) => total(b) - total(a) || a.label.localeCompare(b.label, "th"));
}

const TOP = 10;

export function OverviewView({
  cases,
  jobs,
  technicians,
  today,
}: {
  cases: OverviewCase[];
  jobs: OverviewJob[];
  technicians: OverviewTech[];
  /** The Bangkok day the page was made, YYYY-MM-DD. */
  today: string;
}) {
  const [period, setPeriod] = useState<PeriodKey>("12m");
  const [board, setBoard] = useState("all");
  const [region, setRegion] = useState<RegionKey | "all">("all");
  const [province, setProvince] = useState("all");
  const [type, setType] = useState("all");
  const [allProvinces, setAllProvinces] = useState(false);
  const [busiestFirst, setBusiestFirst] = useState(true);

  const span = useMemo(() => range(period, today), [period, today]);
  const filtered = board !== "all" || region !== "all" || province !== "all" || type !== "all";

  const pickRegion = (r: RegionKey | "all") => {
    setRegion(r);
    setProvince("all");
    setAllProvinces(false);
  };

  // Everything but the area, which the region chart leaves out: it stays a
  // full list to compare against and to pick from, with the choice marked.
  const base = useMemo(() => {
    const keep = (x: OverviewCase | OverviewJob) =>
      (!span || (x.day >= span.from && x.day <= span.to)) &&
      (board === "all" || x.board === board) &&
      (type === "all" || typeKey(x.type) === type);
    return { cases: cases.filter(keep), jobs: jobs.filter(keep) };
  }, [cases, jobs, span, board, type]);
  const inRegion = useMemo(
    () => base.cases.filter((c) => region === "all" || regionKey(c.province) === region),
    [base, region]
  );
  const shown = useMemo(() => {
    const here = (x: OverviewCase | OverviewJob) =>
      (region === "all" || regionKey(x.province) === region) && (province === "all" || x.province === province);
    return { cases: base.cases.filter(here), jobs: base.jobs.filter(here) };
  }, [base, region, province]);

  const isClosed = (c: OverviewCase) => c.closed;
  const byRegion = useMemo(() => {
    const found = tally(base.cases, (c) => regionKey(c.province), (k) => regionName(k as RegionKey), isClosed);
    // A region with nothing in it is a finding too.
    const rest = REGIONS.filter((r) => !found.some((f) => f.key === r.value)).map((r) => ({
      key: r.value,
      label: r.label,
      done: 0,
      open: 0,
    }));
    const all: Tally[] = [...found, ...rest];
    return [...all.filter((r) => r.key !== UNKNOWN), ...all.filter((r) => r.key === UNKNOWN)];
  }, [base]);
  const byProvince = useMemo(
    () =>
      tally(
        inRegion.filter((c) => c.province),
        (c) => c.province as string,
        (k) => k,
        isClosed
      ),
    [inRegion]
  );
  const byType = useMemo(
    () => tally(shown.cases, (c) => typeKey(c.type), typeName, isClosed),
    [shown]
  );
  const provinceOptions = byProvince.map((p) => p.key).sort((a, b) => a.localeCompare(b, "th"));
  const typeOptions = useMemo(() => {
    const present = new Set(cases.map((c) => typeKey(c.type)));
    return [...WO_TYPES.map((t) => t.value as string), OTHER].filter((t) => present.has(t));
  }, [cases]);

  // By day for a single month, by month for anything longer.
  const byDay = period === "month" || period === "last";
  const trend = useMemo<Tally[]>(() => {
    const keyOf = (c: OverviewCase) => (byDay ? c.day : c.day.slice(0, 7));
    const found = new Map(tally(shown.cases, keyOf, (k) => k, isClosed).map((t) => [t.key, t]));
    let keys: string[];
    if (byDay && span) keys = periodDays({ unit: "month", ...span });
    else {
      const days = shown.cases.map((c) => c.day.slice(0, 7)).filter(Boolean).sort();
      const first = span?.from ?? (days[0] ? `${days[0]}-01` : today);
      const last = (span?.to ?? (days.length ? `${days[days.length - 1]}-01` : today)).slice(0, 7);
      keys = [];
      for (let d = first; d.slice(0, 7) <= last; d = addMonths(d, 1)) keys.push(d.slice(0, 7));
    }
    return keys.map((k) => ({
      key: k,
      label: byDay ? dmy(k) : monthLabel(k),
      done: found.get(k)?.done ?? 0,
      open: found.get(k)?.open ?? 0,
    }));
  }, [shown, byDay, span, today]);

  const closed = shown.cases.filter(isClosed).length;
  const open = shown.cases.length - closed;
  const overdue = shown.cases.filter((c) => c.overdue).length;

  return (
    <div>
      <PageHeader title="Service Board" subtitle="ภาพรวมเคสตามพื้นที่ และปริมาณงานของช่างแต่ละคน">
        <Link href="/tv" target="_blank" className="inline-flex min-h-(--control-h) items-center gap-2 rounded-md border border-input bg-card px-3 text-sm font-medium hover:bg-muted active:bg-muted/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <Tv className="h-4 w-4" /> เปิดบนจอ TV
        </Link>
      </PageHeader>

      <div role="group" aria-label="บอร์ด" className={TAB_STRIP}>
        {SERVICE_BOARDS.map((b) => (
          <Link
            key={b.value}
            href="/service-board"
            onClick={() => saveBoardUi({ ...parseBoardUi(readBoardUiCookie()), tab: b.value })}
            className={tabClass(false)}
          >
            {b.label}
          </Link>
        ))}
        <span aria-current="page" className={tabClass(true)}>
          <ChartColumn className="mr-1.5 h-4 w-4" /> ภาพรวม
        </span>
      </div>

      {/* Every filter in one place, above everything it changes. */}
      <div className="mb-4 space-y-3">
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
          <ChipRow label="ช่วงเวลา">
            {PERIODS.map((p) => (
              <Chip key={p.value} active={period === p.value} onClick={() => setPeriod(p.value)}>
                {p.label}
              </Chip>
            ))}
          </ChipRow>
          <ChipRow label="บอร์ด">
            {[{ value: "all", label: "ทุกบอร์ด" }, ...SERVICE_BOARDS].map((b) => (
              <Chip key={b.value} active={board === b.value} onClick={() => setBoard(b.value)}>
                {b.label}
              </Chip>
            ))}
          </ChipRow>
        </div>
        <div className="grid grid-cols-1 gap-2 sm:flex sm:flex-wrap sm:items-center">
          <Select
            aria-label="ภาค"
            className="sm:w-64"
            value={region}
            onChange={(e) => pickRegion(e.target.value as RegionKey | "all")}
          >
            <option value="all">ทุกภาค</option>
            {REGIONS.map((r) => (
              <option key={r.value} value={r.value}>
                {r.label}
              </option>
            ))}
            <option value={UNKNOWN}>{UNKNOWN_LABEL}</option>
          </Select>
          <Select
            aria-label="จังหวัด"
            className="sm:w-48"
            value={province}
            disabled={region === UNKNOWN}
            onChange={(e) => setProvince(e.target.value)}
          >
            <option value="all">ทุกจังหวัด</option>
            {/* A choice the other filters have since emptied is still the choice. */}
            {province !== "all" && !provinceOptions.includes(province) ? (
              <option value={province}>{province}</option>
            ) : null}
            {provinceOptions.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </Select>
          <Select aria-label="ประเภท" className="sm:w-48" value={type} onChange={(e) => setType(e.target.value)}>
            <option value="all">ทุกประเภท</option>
            {typeOptions.map((t) => (
              <option key={t} value={t}>
                {typeName(t)}
              </option>
            ))}
          </Select>
          {filtered ? (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setBoard("all");
                pickRegion("all");
                setType("all");
              }}
            >
              <X className="h-4 w-4" /> ล้างตัวกรอง
            </Button>
          ) : null}
        </div>
      </div>

      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="เคสทั้งหมด" value={shown.cases.length} note={span ? `${dmy(span.from)} ถึง ${dmy(span.to)}` : "ตั้งแต่เริ่มมีข้อมูล"} />
        <Stat label="ปิดแล้ว" value={closed} note={`${pct(closed, shown.cases.length)}% ของเคสทั้งหมด`} dot={DONE} />
        <Stat label="ยังไม่ปิด" value={open} note={`${pct(open, shown.cases.length)}% ของเคสทั้งหมด`} dot={OPEN} />
        <Stat label="เลยกำหนด SLA" value={overdue} note="เคสที่ยังไม่ปิดและเลยกำหนดแล้ว" alert={overdue > 0} />
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <ChartCard title="เคสตามภาค" hint="กดที่ภาคเพื่อดูเฉพาะภาคนั้น">
          <Bars
            rows={byRegion}
            selected={region}
            onPick={(k) => pickRegion(k === region ? "all" : (k as RegionKey))}
          />
        </ChartCard>
        <ChartCard
          title={region === "all" ? "จังหวัดที่มีเคสมากที่สุด" : `เคสตามจังหวัด: ${regionName(region)}`}
          hint="กดที่จังหวัดเพื่อดูเฉพาะจังหวัดนั้น"
        >
          <Bars
            rows={allProvinces ? byProvince : byProvince.slice(0, TOP)}
            selected={province}
            onPick={(k) => setProvince(k === province ? "all" : k)}
            empty={region === UNKNOWN ? "ที่อยู่ของไซต์เหล่านี้ไม่มีชื่อจังหวัด" : undefined}
          />
          {byProvince.length > TOP ? (
            <Button variant="ghost" size="sm" className="mt-2" onClick={() => setAllProvinces(!allProvinces)}>
              {allProvinces ? `ดูแค่ ${TOP} อันดับแรก` : `ดูทั้งหมด ${byProvince.length} จังหวัด`}
            </Button>
          ) : null}
        </ChartCard>
        <ChartCard title={byDay ? "เคสที่เปิดในแต่ละวัน" : "เคสที่เปิดในแต่ละเดือน"}>
          <Columns rows={trend} unit={byDay ? "วันที่" : "เดือน"} short={(t) => (byDay ? String(+t.key.slice(8)) : t.label)} />
        </ChartCard>
        <ChartCard title="เคสตามประเภท">
          <Bars rows={byType} />
        </ChartCard>
      </div>

      <TechnicianLoad
        jobs={shown.jobs}
        technicians={technicians}
        busiestFirst={busiestFirst}
        onFlip={() => setBusiestFirst(!busiestFirst)}
      />

      <p className="mt-3 text-xs text-muted-foreground">
        ภาคและจังหวัดอ่านจากที่อยู่ของไซต์งาน — ไซต์ที่ขึ้น &quot;{UNKNOWN_LABEL}&quot; แก้ได้โดยเติมชื่อจังหวัดในที่อยู่
      </p>
    </div>
  );
}

function Stat({
  label,
  value,
  note,
  dot,
  alert = false,
}: {
  label: string;
  value: number;
  note: string;
  dot?: string;
  alert?: boolean;
}) {
  return (
    <Card className="min-w-0 p-4">
      <div className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
        {dot ? <span className={cn("h-2.5 w-2.5 shrink-0 rounded-sm", dot)} /> : null}
        {label}
      </div>
      <div className={cn("mt-1 text-3xl font-semibold", alert && "text-destructive")}>{nf.format(value)}</div>
      <div className="mt-1 text-xs text-muted-foreground">{note}</div>
    </Card>
  );
}

function Legend({ done = "ปิดแล้ว", open = "ยังไม่ปิด" }: { done?: string; open?: string }) {
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
      <span className="inline-flex items-center gap-1.5">
        <span className={cn("h-2.5 w-2.5 rounded-sm", DONE)} /> {done}
      </span>
      <span className="inline-flex items-center gap-1.5">
        <span className={cn("h-2.5 w-2.5 rounded-sm", OPEN)} /> {open}
      </span>
    </div>
  );
}

function ChartCard({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <Card className="min-w-0">
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
          <Legend />
          {hint ? <span className="text-xs text-muted-foreground">{hint}</span> : null}
        </div>
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  );
}

const Empty = ({ children = "ไม่มีข้อมูลในตัวกรองนี้" }: { children?: React.ReactNode }) => (
  <p className="py-8 text-center text-sm text-muted-foreground">{children}</p>
);

/** The bar itself: finished then unfinished, a gap between, on one scale. */
function Bar({ row, max }: { row: Tally; max: number }) {
  return (
    <span className="flex h-3 w-full gap-0.5">
      {row.done ? (
        <span
          className={cn("h-full", DONE, row.open ? "" : "rounded-r")}
          style={{ width: `${(row.done / max) * 100}%`, minWidth: 2 }}
        />
      ) : null}
      {row.open ? (
        <span
          className={cn("h-full rounded-r", OPEN)}
          style={{ width: `${(row.open / max) * 100}%`, minWidth: 2 }}
        />
      ) : null}
    </span>
  );
}

/** On a phone the bar takes a line of its own: beside the name and the figures it had 50px. */
const BAR_ROW =
  "grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 px-2 py-1.5 text-left text-sm sm:grid-cols-[minmax(0,12.5rem)_minmax(0,1fr)_auto]";
const BAR_CELL = "max-sm:order-last max-sm:col-span-2";

/** Ranked bars. With `onPick` each row is a button that filters by it. */
function Bars({
  rows,
  selected = "all",
  onPick,
  empty,
}: {
  rows: Tally[];
  selected?: string;
  onPick?: (key: string) => void;
  empty?: string;
}) {
  const max = Math.max(1, ...rows.map(total));
  if (!rows.some(total)) return <Empty>{empty}</Empty>;
  return (
    <ul className="-mx-2">
      {rows.map((r) => {
        const body = (
          <>
            <span className="min-w-0 truncate" title={r.label}>
              {r.label}
            </span>
            <span className={BAR_CELL}>
              <Bar row={r} max={max} />
            </span>
            <span className="flex items-baseline justify-end gap-2 tabular-nums">
              <span className="min-w-10 text-right font-semibold">{nf.format(total(r))}</span>
              <span className="w-16 text-right text-xs text-muted-foreground">
                {r.open ? `ค้าง ${nf.format(r.open)}` : "—"}
              </span>
            </span>
          </>
        );
        return (
          <li key={r.key}>
            {onPick ? (
              <button
                type="button"
                aria-pressed={selected === r.key}
                onClick={() => onPick(r.key)}
                className={cn(
                  BAR_ROW,
                  "rounded-md transition-colors hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:min-h-11",
                  selected === r.key && "bg-muted font-medium",
                  selected !== "all" && selected !== r.key && "opacity-50 hover:opacity-100"
                )}
              >
                {body}
              </button>
            ) : (
              <div className={BAR_ROW}>{body}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** A round step for the axis, so its top line is a number people say. */
function niceMax(v: number) {
  const mag = 10 ** Math.floor(Math.log10(Math.max(v, 1)));
  return [1, 2, 2.4, 3, 4, 5, 6, 8, 10].map((s) => s * mag).find((s) => s >= v) ?? v;
}

/** Cases over time, with the same figures as a table underneath. */
function Columns({ rows, unit, short }: { rows: Tally[]; unit: string; short: (t: Tally) => string }) {
  const [at, setAt] = useState<string | null>(null);
  const top = niceMax(Math.max(...rows.map(total), 0));
  const hit = rows.find((r) => r.key === at);
  // Labels thin out as columns multiply; every column still answers a pointer.
  const every = Math.ceil(rows.length / 12);
  if (!rows.some(total)) return <Empty />;
  return (
    <>
      {/* The reading has a line of its own: nothing to cover the columns, and
          a thumb is never on top of it. */}
      <p className="mb-2 min-h-5 text-xs text-muted-foreground" aria-live="polite">
        {hit ? (
          <>
            <b className="text-sm font-semibold text-foreground">{nf.format(total(hit))} เคส</b> · {hit.label} · ปิดแล้ว{" "}
            {nf.format(hit.done)} · ยังไม่ปิด {nf.format(hit.open)}
          </>
        ) : (
          "ชี้หรือแตะที่แท่งเพื่อดูตัวเลข"
        )}
      </p>
      <div className="flex gap-2">
        <div className="flex h-44 w-7 shrink-0 flex-col justify-between text-right text-[11px] leading-none tabular-nums text-muted-foreground">
          <span>{nf.format(top)}</span>
          {top % 2 === 0 ? <span>{nf.format(top / 2)}</span> : null}
          <span>0</span>
        </div>
        <div className="min-w-0 flex-1">
          <div className="relative h-44 border-b border-border">
            <span className="absolute inset-x-0 top-0 border-t border-border/60" />
            {top % 2 === 0 ? <span className="absolute inset-x-0 top-1/2 border-t border-border/60" /> : null}
            <div className="relative flex h-full" onPointerLeave={() => setAt(null)}>
              {rows.map((r) => (
                <button
                  key={r.key}
                  type="button"
                  aria-label={`${r.label}: ${total(r)} เคส ปิดแล้ว ${r.done} ยังไม่ปิด ${r.open}`}
                  onPointerEnter={() => setAt(r.key)}
                  onFocus={() => setAt(r.key)}
                  onClick={() => setAt(r.key)}
                  className={cn(
                    "flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-0.5 rounded-t-sm px-px focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                    at === r.key && "bg-muted/70"
                  )}
                >
                  {r.open ? (
                    <span
                      className={cn("w-full max-w-6 shrink-0 rounded-t", OPEN)}
                      style={{ height: `${(r.open / top) * 100}%`, minHeight: 2 }}
                    />
                  ) : null}
                  {r.done ? (
                    <span
                      className={cn("w-full max-w-6 min-h-0.5", DONE, r.open ? "" : "rounded-t")}
                      style={{ height: `${(r.done / top) * 100}%` }}
                    />
                  ) : null}
                </button>
              ))}
            </div>
          </div>
          <div className="mt-1 flex text-[11px] text-muted-foreground">
            {rows.map((r, i) => (
              <span key={r.key} className="min-w-0 flex-1 text-center leading-tight">
                {i % every === 0 ? short(r) : null}
              </span>
            ))}
          </div>
        </div>
      </div>
      <details className="mt-3 text-sm">
        <summary className="cursor-pointer rounded-sm text-xs text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          ดูเป็นตาราง
        </summary>
        <div className="mt-2 max-h-64 overflow-auto">
          <table className="w-full tabular-nums">
            <thead className="text-xs text-muted-foreground">
              <tr className="border-b border-border">
                <th className="py-1.5 text-left font-medium">{unit}</th>
                <th className="py-1.5 text-right font-medium">ทั้งหมด</th>
                <th className="py-1.5 text-right font-medium">ปิดแล้ว</th>
                <th className="py-1.5 text-right font-medium">ยังไม่ปิด</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.key} className="border-b border-border last:border-0">
                  <td className="py-1.5">{r.label}</td>
                  <td className="py-1.5 text-right font-medium">{nf.format(total(r))}</td>
                  <td className="py-1.5 text-right">{nf.format(r.done)}</td>
                  <td className="py-1.5 text-right">{nf.format(r.open)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </>
  );
}

/**
 * Who has taken how much. A job counts once for each person on it, leading or
 * helping. Everyone working is listed, those with nothing included: that is
 * the other half of the question.
 */
function TechnicianLoad({
  jobs,
  technicians,
  busiestFirst,
  onFlip,
}: {
  jobs: OverviewJob[];
  technicians: OverviewTech[];
  busiestFirst: boolean;
  onFlip: () => void;
}) {
  const { people, unnamed } = useMemo(() => {
    const m = new Map(
      technicians.map((t) => [
        t.id,
        { key: t.id, label: t.nickname ? `${t.nickname} · ${t.name}` : t.name, tech: t, done: 0, open: 0, lead: 0, helper: 0 },
      ])
    );
    let unnamed = 0;
    for (const j of jobs) {
      const crew = j.lead ? [j.lead, ...j.helpers] : j.helpers;
      if (!crew.length) unnamed++;
      for (const id of crew) {
        const p = m.get(id);
        if (!p) continue;
        if (j.done) p.done++;
        else p.open++;
        if (id === j.lead) p.lead++;
        else p.helper++;
      }
    }
    return {
      people: [...m.values()]
        .filter((p) => p.tech.active || total(p) > 0)
        .sort((a, b) => total(b) - total(a) || a.label.localeCompare(b.label, "th")),
      unnamed,
    };
  }, [jobs, technicians]);

  const max = Math.max(1, ...people.map(total));
  const working = people.filter((p) => p.tech.active);
  const mean = working.length ? working.reduce((n, p) => n + total(p), 0) / working.length : 0;
  const most = people[0];
  // Someone on พักงาน has few jobs for a reason; the least is among those working.
  const fewest = working.length ? total(working[working.length - 1]) : 0;
  const atFewest = working.filter((p) => total(p) === fewest);
  const short = (p: (typeof people)[number]) => p.tech.nickname || p.tech.name;
  const list = busiestFirst ? people : [...people].reverse();

  return (
    <Card className="mt-4 min-w-0">
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle>งานของช่างแต่ละคน</CardTitle>
          <Button variant="outline" size="sm" onClick={onFlip}>
            {busiestFirst ? <ArrowDownWideNarrow className="h-4 w-4" /> : <ArrowUpNarrowWide className="h-4 w-4" />}
            {busiestFirst ? "มากไปน้อย" : "น้อยไปมาก"}
          </Button>
        </div>
        <Legend done="ทำเสร็จแล้ว" open="ยังไม่เสร็จ" />
      </CardHeader>
      <CardContent>
        {!people.some(total) ? (
          <Empty />
        ) : (
          <>
            <dl className="mb-4 grid grid-cols-1 gap-3 rounded-md bg-muted/50 p-3 text-sm sm:grid-cols-3">
              <div className="min-w-0">
                <dt className="text-xs text-muted-foreground">รับงานมากที่สุด</dt>
                <dd className="font-semibold">
                  {short(most)} · {nf.format(total(most))} งาน
                </dd>
              </div>
              <div className="min-w-0">
                <dt className="text-xs text-muted-foreground">รับงานน้อยที่สุด</dt>
                <dd className="font-semibold">
                  {atFewest.length > 2 ? `${atFewest.length} คน` : atFewest.map(short).join(", ")} · {nf.format(fewest)} งาน
                </dd>
              </div>
              <div className="min-w-0">
                <dt className="text-xs text-muted-foreground">เฉลี่ยต่อคน ({working.length} คนที่ใช้งานอยู่)</dt>
                <dd className="font-semibold">{mean.toFixed(1)} งาน</dd>
              </div>
            </dl>
            <ul className="-mx-2">
              {list.map((p) => (
                <li
                  key={p.key}
                  className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 px-2 py-1.5 text-sm sm:grid-cols-[minmax(0,14rem)_minmax(0,1fr)_auto]"
                >
                  <span className="min-w-0 truncate" title={p.label}>
                    {p.label}
                    {p.tech.active ? null : <span className="text-xs text-muted-foreground"> · พักงาน</span>}
                  </span>
                  <span className={BAR_CELL}>
                    <Bar row={p} max={max} />
                  </span>
                  <span className="flex items-baseline justify-end gap-2 tabular-nums">
                    <span className="min-w-10 text-right font-semibold">{nf.format(total(p))}</span>
                    <span className="w-16 text-right text-xs text-muted-foreground">
                      {p.open ? `ค้าง ${nf.format(p.open)}` : "—"}
                    </span>
                    <span className="hidden w-36 text-right text-xs text-muted-foreground md:inline">
                      หัวหน้า {nf.format(p.lead)} · ผู้ช่วย {nf.format(p.helper)}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          </>
        )}
        <p className="mt-3 text-xs text-muted-foreground">
          {unnamed ? `มีอีก ${nf.format(unnamed)} งานที่ไม่ได้ระบุช่าง จึงไม่ได้นับให้ใคร · ` : ""}
          นับทั้งงานซ่อมและงาน PM ไม่รวมงานที่ยกเลิกหรือถูกปฏิเสธ
        </p>
      </CardContent>
    </Card>
  );
}
