"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { addMonths, eachDayOfInterval, endOfMonth, endOfWeek, format, startOfMonth, startOfWeek } from "date-fns";
import { th } from "date-fns/locale";
import { ChevronLeft, ChevronRight, Search } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";
import { Input } from "@/components/ui/input";
import { bangkokDay } from "@/lib/format";
import { standbyLabel } from "@/lib/standby";
import { techColor } from "@/lib/technician-colors";
import { cn } from "@/lib/utils";
import { SiteName } from "@/components/app/site-name";
import { entryDays, shortName, spanDays, teamNames } from "./cal-days";
import type { CalEntry, CalTech, DayOff, Standby } from "./technician-calendar";

type Kind = CalEntry["kind"] | "leave" | "standby";

/** What a dot stands for. The legend above the cards is drawn from this. */
const KINDS: Record<Kind, { label: string; dot: string }> = {
  wo: { label: "ใบงาน", dot: "bg-sky-500" },
  activity: { label: "ประชุม/อบรม/สอบ", dot: "bg-violet-500" },
  duty: { label: "Site-Duty", dot: "bg-red-500" },
  leave: { label: "ลา", dot: "bg-amber-500" },
  standby: { label: "Stand by", dot: "bg-teal-500" },
};
/** How someone's today looks: the badge on their card, and what the cards are filtered by. */
type Status = "free" | "standby" | "busy" | "leave" | "off";
const STATUS: Record<Status, { label: string; tone: "success" | "teal" | "primary" | "warning" | "danger" }> = {
  free: { label: "ว่าง", tone: "success" },
  standby: { label: "Stand by", tone: "teal" },
  busy: { label: "มีงาน", tone: "primary" },
  leave: { label: "ลา", tone: "warning" },
  off: { label: "หยุด", tone: "danger" },
};
/** Dots a day has room for; the rest are in its list. */
const CELL_DOTS = 3;

const FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
const WEEKDAYS = ["อา", "จ", "อ", "พ", "พฤ", "ศ", "ส"];

/** One thing on one person's calendar. */
type Row = {
  id: string;
  kind: Kind;
  days: string[];
  time: string | null;
  label: string;
  sub: string;
  site?: string | null;
  href: string | null;
  closed: boolean;
};

const asDate = (ymd: string) => {
  const [y, m, d] = ymd.split("-").map(Number);
  return new Date(y, m - 1, d);
};
const dayText = (ymd: string) => format(asDate(ymd), "d MMM", { locale: th });

/** Everyone the filters show, each on a card with their own month. */
export function TechCards({
  people,
  entries,
  daysOff,
  standby,
  offDays,
  teamName,
}: {
  people: CalTech[];
  entries: (CalEntry & { on: CalTech[] })[];
  daysOff: DayOff[];
  standby: Standby[];
  /** Company holidays, YYYY-MM-DD. */
  offDays: Set<string>;
  teamName: Map<string, string>;
}) {
  const today = bangkokDay(new Date());
  const [month, setMonth] = useState(() => today.slice(0, 7));
  const first = asDate(`${month}-01`);
  const move = (n: number) => setMonth(format(addMonths(first, n), "yyyy-MM"));

  const rowsOf = useMemo(() => {
    const map = new Map<string, Row[]>();
    const add = (id: string, row: Row) => {
      const list = map.get(id);
      if (list) list.push(row);
      else map.set(id, [row]);
    };
    for (const e of entries) {
      const row: Row = {
        id: e.id,
        kind: e.kind,
        days: entryDays(e),
        time: e.startTime ? [e.startTime, e.endTime].filter(Boolean).join("–") : null,
        label: e.label,
        sub: e.statusLabel,
        site: e.site,
        href: e.href,
        closed: e.closed,
      };
      for (const t of e.on) add(t.id, row);
    }
    for (const d of daysOff) {
      if (!d.technicianId) continue;
      add(d.technicianId, {
        id: `off-${d.id}`,
        kind: "leave",
        days: spanDays(d.start, d.end),
        time: null,
        label: d.title ? `ลา · ${d.title}` : "ลา",
        sub: "",
        href: null,
        closed: false,
      });
    }
    for (const s of standby) {
      add(s.technicianId, {
        id: `standby-${s.id}`,
        kind: "standby",
        days: spanDays(s.start, s.end),
        time: null,
        label: standbyLabel(s.note),
        sub: "",
        href: null,
        closed: false,
      });
    }
    for (const list of map.values())
      list.sort((a, b) => a.days[0].localeCompare(b.days[0]) || (a.time ?? "").localeCompare(b.time ?? ""));
    return map;
  }, [entries, daysOff, standby]);

  // --- Which cards: by name, and by how their today looks --------------------
  const [q, setQ] = useState("");
  const [status, setStatus] = useState<Status | null>(null);
  const holiday = offDays.has(today);
  const statusOf = (id: string): Status => {
    const now = (rowsOf.get(id) ?? []).filter((r) => r.days.includes(today));
    if (now.some((r) => r.kind === "leave")) return "leave";
    if (now.some((r) => r.kind !== "standby")) return "busy";
    // Ready to go even on a holiday.
    return now.length ? "standby" : holiday ? "off" : "free";
  };
  const word = q.trim().toLowerCase();
  const found = people
    .filter((p) => !word || [p.name, p.nickname, teamNames(p, teamName)].some((v) => v?.toLowerCase().includes(word)))
    .map((p) => ({ person: p, status: statusOf(p.id) }));
  const shown = found.filter((f) => !status || f.status === status);
  // On a holiday nobody is "free", and on any other day nobody is "off".
  const choices: Status[] = [holiday ? "off" : "free", "standby", "busy", "leave"];

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="relative w-full sm:w-64">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            aria-label="ค้นหาการ์ดช่าง"
            placeholder="ค้นหาชื่อ ชื่อเล่น หรือทีม…"
            className="pl-9"
          />
        </div>
        <div role="group" aria-label="สถานะวันนี้" className="flex flex-wrap items-center gap-1.5">
          <span className="text-xs text-muted-foreground">วันนี้</span>
          <Chip active={!status} onClick={() => setStatus(null)}>
            ทุกคน {found.length}
          </Chip>
          {choices.map((c) => (
            <Chip key={c} active={status === c} onClick={() => setStatus(status === c ? null : c)}>
              {STATUS[c].label} {found.filter((f) => f.status === c).length}
            </Chip>
          ))}
        </div>
      </div>
      <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-2">
        <div className="flex items-center gap-1">
          <Button variant="outline" size="icon" aria-label="เดือนก่อนหน้า" onClick={() => move(-1)}>
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <span aria-live="polite" className="min-w-36 text-center text-sm font-semibold">
            {format(first, "MMMM yyyy", { locale: th })}
          </span>
          <Button variant="outline" size="icon" aria-label="เดือนถัดไป" onClick={() => move(1)}>
            <ChevronRight className="h-4 w-4" />
          </Button>
          <Button
            variant="outline"
            className="ml-1"
            disabled={month === today.slice(0, 7)}
            onClick={() => setMonth(today.slice(0, 7))}
          >
            เดือนนี้
          </Button>
        </div>
        <ul className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
          {Object.values(KINDS).map((k) => (
            <li key={k.label} className="flex items-center gap-1.5">
              <span aria-hidden className={cn("h-2 w-2 rounded-full", k.dot)} /> {k.label}
            </li>
          ))}
        </ul>
      </div>

      <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
        {shown.map(({ person: p, status: s }) => (
          <TechCard
            // Another month starts with no day picked.
            key={`${p.id}-${month}`}
            person={p}
            status={s}
            team={teamNames(p, teamName)}
            rows={rowsOf.get(p.id) ?? []}
            month={month}
            today={today}
            offDays={offDays}
          />
        ))}
      </ul>
      {shown.length ? null : (
        <p className="rounded-lg border border-dashed border-border py-10 text-center text-sm text-muted-foreground">
          ไม่มีช่างตามตัวกรองนี้
        </p>
      )}
    </div>
  );
}

function TechCard({
  person,
  status,
  team,
  rows,
  month,
  today,
  offDays,
}: {
  person: CalTech;
  status: Status;
  team: string;
  rows: Row[];
  /** YYYY-MM. */
  month: string;
  today: string;
  offDays: Set<string>;
}) {
  const [day, setDay] = useState<string | null>(null);
  const first = asDate(`${month}-01`);
  const cells = eachDayOfInterval({
    start: startOfWeek(startOfMonth(first)),
    end: endOfWeek(endOfMonth(first)),
  }).map((d) => format(d, "yyyy-MM-dd"));

  const inMonth = rows.filter((r) => r.days.some((d) => d.startsWith(month)));
  const byDay = new Map<string, Row[]>();
  for (const r of inMonth) for (const d of r.days) byDay.set(d, [...(byDay.get(d) ?? []), r]);

  // With no day picked, this month lists what is still ahead.
  const ahead = month === today.slice(0, 7);
  const listed = day
    ? (byDay.get(day) ?? [])
    : ahead
      ? inMonth.filter((r) => r.days[r.days.length - 1] >= today)
      : inMonth;

  const name = shortName(person);

  return (
    <li className="flex min-w-0 flex-col rounded-lg border border-border bg-card p-4 shadow-sm">
      <div className="flex items-center gap-3">
        <span aria-hidden className="h-4 w-4 shrink-0 rounded-full" style={{ backgroundColor: techColor(person) }} />
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-sm font-semibold">{name}</h2>
          <p className="truncate text-xs text-muted-foreground">
            {[person.nickname ? person.name : null, team, person.active ? null : "พักงาน"].filter(Boolean).join(" · ")}
          </p>
        </div>
        <Badge tone={STATUS[status].tone}>วันนี้{status === "standby" ? " " : ""}{STATUS[status].label}</Badge>
      </div>

      <div className="mt-3 grid grid-cols-7 gap-0.5 text-center">
        {WEEKDAYS.map((w, i) => (
          <span key={w} className={cn("pb-1 text-xs text-muted-foreground", i === 0 && "text-destructive")}>
            {w}
          </span>
        ))}
        {cells.map((d, i) => {
          if (!d.startsWith(month)) return <span key={d} />;
          const on = byDay.get(d) ?? [];
          const box = cn(
            "flex h-10 flex-col items-center justify-center rounded-md text-xs tabular-nums pointer-coarse:h-11",
            (i % 7 === 0 || offDays.has(d)) && "bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-300",
            d === today && "font-bold ring-1 ring-inset ring-primary"
          );
          const inside = (
            <>
              {Number(d.slice(8))}
              <span aria-hidden className="mt-1 flex h-1.5 items-center gap-0.5">
                {on.slice(0, CELL_DOTS).map((r) => (
                  <span
                    key={r.id}
                    className={cn("h-1.5 w-1.5 rounded-full", KINDS[r.kind].dot, r.closed && "opacity-40")}
                  />
                ))}
                {on.length > CELL_DOTS ? <span className="text-[10px] leading-none">+</span> : null}
              </span>
            </>
          );
          // Only a day with something on it can be pressed.
          return on.length ? (
            <button
              key={d}
              type="button"
              aria-pressed={day === d}
              aria-label={`${dayText(d)} ${on.length} รายการ`}
              title={on.map((r) => r.label).join("\n")}
              onClick={() => setDay(day === d ? null : d)}
              className={cn(
                box,
                FOCUS,
                "transition-colors hover:bg-muted active:bg-muted/70",
                day === d && "bg-accent text-accent-foreground ring-2 ring-inset ring-primary"
              )}
            >
              {inside}
            </button>
          ) : (
            <span key={d} className={box}>
              {inside}
            </span>
          );
        })}
      </div>

      <div className="mt-3 flex items-center justify-between gap-2 border-t border-border pt-3 text-xs text-muted-foreground">
        <span>
          {day ? dayText(day) : ahead ? "ตั้งแต่วันนี้ถึงสิ้นเดือน" : "ทั้งเดือน"} · {listed.length} รายการ
        </span>
        {day ? (
          <button
            type="button"
            onClick={() => setDay(null)}
            className={cn("-my-1 rounded px-1 py-1 text-primary hover:underline pointer-coarse:min-h-9", FOCUS)}
          >
            ดูทั้งหมด
          </button>
        ) : null}
      </div>
      {listed.length ? (
        // Four or so rows, then it scrolls, so one busy person's card does not
        // stretch the whole line of cards.
        <ul className="mt-1 max-h-56 overflow-y-auto">
          {listed.map((r) => (
            <li key={r.id}>
              <RowBox href={r.href}>
                <span aria-hidden className={cn("mt-1.5 h-2 w-2 shrink-0 rounded-full", KINDS[r.kind].dot, r.closed && "opacity-40")} />
                <span className="min-w-0 flex-1">
                  <span className="block text-xs tabular-nums text-muted-foreground">
                    {[
                      r.days.length > 1
                        ? `${dayText(r.days[0])} – ${dayText(r.days[r.days.length - 1])}`
                        : dayText(r.days[0]),
                      r.time,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                  <span className="line-clamp-2 break-words text-sm">{r.label}</span>
                  {r.sub ? <span className="block truncate text-xs text-muted-foreground">{r.sub}</span> : null}
                  {r.site ? (
                    <span className="block text-xs text-muted-foreground">
                      <SiteName stored={r.site} className="truncate" />
                    </span>
                  ) : null}
                </span>
              </RowBox>
            </li>
          ))}
        </ul>
      ) : (
        <p className="py-4 text-center text-sm text-muted-foreground">ไม่มีรายการ</p>
      )}
    </li>
  );
}

function RowBox({ href, children }: { href: string | null; children: React.ReactNode }) {
  const box = "flex gap-2 rounded-md px-1 py-1.5";
  return href ? (
    <Link href={href} className={cn(box, "hover:bg-muted active:bg-muted/70 focus-visible:ring-inset", FOCUS)}>
      {children}
    </Link>
  ) : (
    <div className={box}>{children}</div>
  );
}
