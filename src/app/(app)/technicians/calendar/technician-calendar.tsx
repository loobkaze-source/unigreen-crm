"use client";

import { useMemo, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { format } from "date-fns";
import { th } from "date-fns/locale";
import {
  CalendarOff,
  Download,
  Trash2,
  Upload,
  CalendarDays,
  Check,
  ChevronDown,
  Filter,
  GraduationCap,
  Search,
  UsersRound,
  Wrench,
  X,
} from "lucide-react";
import { PageHeader } from "@/components/app/page-header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Modal } from "@/components/ui/modal";
import { MonthCalendar, type CalendarItem } from "@/components/app/month-calendar";
import { SERVICE_BOARDS } from "@/lib/departments";
import { useStoredChoice, useStoredList } from "@/lib/use-stored-choice";
import { cn } from "@/lib/utils";
import { techColor, textOn } from "@/lib/technician-colors";
import {
  deleteDayOff,
  previewDaysOff,
  saveDaysOff,
  type DayOffPreviewRow,
} from "./actions";

/** One job or course, with everyone on it. Built by the page. */
export type CalEntry = {
  id: string;
  kind: "wo" | "training";
  /** First and last day, YYYY-MM-DD in Bangkok time. */
  start: string;
  end: string;
  /** "HH:MM" Bangkok on the first day / last day; null when not set. */
  startTime: string | null;
  endTime: string | null;
  /** Null when there is no page to open (a course, on ปฏิทินของฉัน). */
  href: string | null;
  label: string;
  statusLabel: string;
  tone: CalendarItem["tone"];
  /** Finished or cancelled job; course already held. */
  closed: boolean;
  board: string | null;
  site: string | null;
  /** Technician ids — owner and crew, or the people on the course. */
  people: string[];
};
/** A stored day off: a holiday for everyone (no technician) or one person's leave. */
export type DayOff = {
  id: string;
  technicianId: string | null;
  /** YYYY-MM-DD, first and last day. */
  start: string;
  end: string;
  title: string;
};
export type CalTech = Tech;
export type CalTeam = Team;
type Tech = {
  id: string;
  name: string;
  nickname: string | null;
  team_id: string | null;
  active: boolean;
  /** Picked on the กองช่าง page; techColor fills in while it is null. */
  color: string | null;
};
type Team = { id: string; name: string };

const ALL = "all";
const NO_TEAM = "none";
/** A booking longer than this is cut short — a typo'd end date must not paint a year. */
const MAX_SPAN_DAYS = 31;

const nextDay = (ymd: string) => {
  const [y, m, d] = ymd.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);
};
/** Every day a booking covers, first to last. */
function spanDays(start: string, end: string): string[] {
  if (!start) return [];
  const days = [start];
  let d = start;
  while (end > d && days.length < MAX_SPAN_DAYS) {
    d = nextDay(d);
    days.push(d);
  }
  return days;
}
const shortName = (t: Tech) => t.nickname || t.name;

export function TechnicianCalendar({
  technicians,
  teams,
  entries,
  daysOff,
  selfId = null,
}: {
  technicians: Tech[];
  teams: Team[];
  entries: CalEntry[];
  daysOff: DayOff[];
  /**
   * ปฏิทินของฉัน: the one technician whose calendar this is. The team and
   * people pickers and the days-off editor go; the rest works as before.
   */
  selfId?: string | null;
}) {
  const self = selfId !== null;
  // Team, people and board are what people come back to — remembered here.
  const [team, setTeam] = useStoredChoice<string>(
    "tech-cal.team",
    [ALL, NO_TEAM, ...teams.map((t) => t.id)],
    ALL
  );
  const [picked, setPicked] = useStoredList("tech-cal.techs");
  const [board, setBoard] = useStoredChoice<string>(
    self ? "my-cal.board" : "tech-cal.board",
    [ALL, ...SERVICE_BOARDS.map((b) => b.value)],
    ALL
  );
  const [showJobs, setShowJobs] = useState(true);
  const [showTraining, setShowTraining] = useState(true);
  const [showClosed, setShowClosed] = useState(true);
  const [showInactive, setShowInactive] = useState(false);
  const [showDaysOff, setShowDaysOff] = useState(true);
  const [daysOffOpen, setDaysOffOpen] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);

  const teamName = useMemo(() => new Map(teams.map((t) => [t.id, t.name])), [teams]);
  const techById = useMemo(() => new Map(technicians.map((t) => [t.id, t])), [technicians]);

  /** The people the team choice allows, before anyone is ticked. */
  const teamPeople = useMemo(
    () =>
      technicians.filter((t) => {
        if (!showInactive && !t.active) return false;
        if (team === ALL) return true;
        if (team === NO_TEAM) return !t.team_id || !teamName.has(t.team_id);
        return t.team_id === team;
      }),
    [technicians, team, teamName, showInactive]
  );
  // Ticks only count inside the chosen team; nothing ticked means everyone in it.
  const ticked = useMemo(() => {
    const inTeam = new Set(teamPeople.map((t) => t.id));
    return picked.filter((id) => inTeam.has(id));
  }, [picked, teamPeople]);
  const shown = useMemo(
    () =>
      selfId !== null
        ? new Set([selfId])
        : new Set(ticked.length ? ticked : teamPeople.map((t) => t.id)),
    [ticked, teamPeople, selfId]
  );
  const toggle = (id: string) =>
    setPicked(ticked.includes(id) ? ticked.filter((x) => x !== id) : [...ticked, id]);

  /** The entries the filters let through, each with only the shown people on it. */
  const visible = useMemo(() => {
    const out: (CalEntry & { on: Tech[] })[] = [];
    for (const e of entries) {
      if (e.kind === "wo" && !showJobs) continue;
      if (e.kind === "training" && !showTraining) continue;
      if (e.closed && !showClosed) continue;
      // Board is a property of jobs; courses are org-wide.
      if (board !== ALL && e.kind === "wo" && e.board !== board) continue;
      const on = e.people
        .filter((p) => shown.has(p))
        .map((p) => techById.get(p))
        .filter((t): t is Tech => !!t);
      if (on.length) out.push({ ...e, on });
    }
    return out;
  }, [entries, showJobs, showTraining, showClosed, board, shown, techById]);

  /** Everyone the filters show, in team order then by name — the day view's rows. */
  const rowsPeople = useMemo(() => {
    const teamOrder = new Map(teams.map((t, i) => [t.id, i]));
    const rank = (t: Tech) => (t.team_id && teamOrder.has(t.team_id) ? teamOrder.get(t.team_id)! : teams.length);
    return technicians
      .filter((t) => shown.has(t.id))
      .sort((a, b) => rank(a) - rank(b) || shortName(a).localeCompare(shortName(b), "th"));
  }, [technicians, teams, shown]);

  const items = useMemo<CalendarItem[]>(() => {
    const out: CalendarItem[] = [];
    for (const e of visible) {
      const people = e.on;
      const names = people.map(shortName).join(", ");
      const sub = [e.statusLabel, names, e.site].filter(Boolean).join(" · ");
      const days = spanDays(e.start, e.end);
      days.forEach((date, i) =>
        out.push({
          id: `${e.id}-${date}`,
          date,
          href: e.href ?? undefined,
          label: days.length > 1 ? `${e.label} (วันที่ ${i + 1}/${days.length})` : e.label,
          // The day cell answers "who is out that day": the people on it,
          // narrowed to the ones the filter shows. The job number stays in the
          // label, which the tooltip and the day's list underneath both show.
          // Each name is a tag in that person's own colour (กองช่าง page).
          people: people.map((t) => ({ id: t.id, name: shortName(t), color: techColor(t) })),
          chip: e.kind === "training" ? "อบรม:" : undefined,
          sub,
          tone: e.tone,
        })
      );
    }
    if (showDaysOff) {
      for (const d of daysOff) {
        const tech = d.technicianId ? techById.get(d.technicianId) : null;
        // Someone's leave shows only while they are among the people shown.
        if (d.technicianId && (!tech || !shown.has(tech.id))) continue;
        const days = spanDays(d.start, d.end);
        days.forEach((date, i) => {
          const nth = days.length > 1 ? ` (วันที่ ${i + 1}/${days.length})` : "";
          out.push(
            tech
              ? {
                  id: `off-${d.id}-${date}`,
                  date,
                  label: `ลา · ${d.title || "ลา"} — ${shortName(tech)}${nth}`,
                  chip: "ลา:",
                  people: [{ id: tech.id, name: shortName(tech), color: techColor(tech) }],
                  tone: "warning",
                }
              : {
                  id: `off-${d.id}-${date}`,
                  date,
                  label: `วันหยุด · ${d.title || "วันหยุด"}${nth}`,
                  chip: d.title || "วันหยุด",
                  tone: "danger",
                }
          );
        });
      }
    }
    // Holidays, then leave, then work: a full cell counts the rest away, and
    // a day off must not be the part that gets counted away.
    const rank = (it: CalendarItem) =>
      !it.id.startsWith("off-") ? 2 : it.people?.length ? 1 : 0;
    return out.sort((a, b) => a.date.localeCompare(b.date) || rank(a) - rank(b));
  }, [visible, daysOff, showDaysOff, techById, shown]);

  /** Holidays for everyone, by day — shaded like Sundays. */
  const offDays = useMemo(() => {
    const set = new Set<string>();
    if (showDaysOff) {
      for (const d of daysOff) if (!d.technicianId) spanDays(d.start, d.end).forEach((x) => set.add(x));
    }
    return set;
  }, [daysOff, showDaysOff]);
  const shownDaysOff = useMemo(() => (showDaysOff ? daysOff : []), [daysOff, showDaysOff]);

  const pickerSummary = ticked.length
    ? ticked
        .slice(0, 3)
        .map((id) => techById.get(id))
        .filter((t): t is Tech => !!t)
        .map(shortName)
        .join(", ") + (ticked.length > 3 ? ` +${ticked.length - 3}` : "")
    : team === ALL
      ? `ทุกคน (${teamPeople.length})`
      : `ทุกคนในทีม (${teamPeople.length})`;

  return (
    <div>
      {self ? (
        <PageHeader
          title="ปฏิทินของฉัน"
          subtitle="งาน การอบรม วันลาของฉัน และวันหยุดบริษัท ตามวันที่นัดหมาย"
        />
      ) : (
        <PageHeader
          title="ปฏิทินช่าง"
          subtitle="ดูงานและการอบรมของช่างแต่ละคน หรือทั้งทีม ตามวันที่นัดหมาย"
        >
          <Button variant="outline" onClick={() => setDaysOffOpen(true)}>
            <CalendarOff className="h-4 w-4" /> วันหยุด/วันลา
          </Button>
        </PageHeader>
      )}

      <div className="mb-4 rounded-lg border border-border bg-card p-4 shadow-sm">
        <div className="mb-3 flex items-center gap-2 text-sm font-medium">
          <Filter className="h-4 w-4 text-primary" /> ตัวกรอง
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {self ? null : (
          <>
          <label className="text-xs text-muted-foreground">
            ทีม
            <Select className="mt-1" value={team} onChange={(e) => setTeam(e.target.value)}>
              <option value={ALL}>ทุกทีม</option>
              {teams.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
              <option value={NO_TEAM}>ยังไม่มีทีม</option>
            </Select>
          </label>
          <div className="text-xs text-muted-foreground">
            ช่าง
            <button
              type="button"
              onClick={() => setPickerOpen(true)}
              className="mt-1 flex h-9 w-full items-center gap-2 rounded-md border border-border bg-card px-3 text-left text-sm text-foreground hover:bg-muted/40"
            >
              <UsersRound className="h-4 w-4 shrink-0 text-muted-foreground" />
              <span className="min-w-0 flex-1 truncate">{pickerSummary}</span>
              {ticked.length ? (
                <span className="rounded-full bg-primary px-1.5 text-[11px] font-medium text-white">
                  {ticked.length}
                </span>
              ) : null}
              <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" />
            </button>
          </div>
          </>
          )}
          <label className="text-xs text-muted-foreground">
            Service Board (ใบงาน)
            <Select className="mt-1" value={board} onChange={(e) => setBoard(e.target.value)}>
              <option value={ALL}>ทุกบอร์ด</option>
              {SERVICE_BOARDS.map((b) => (
                <option key={b.value} value={b.value}>
                  {b.label}
                </option>
              ))}
            </Select>
          </label>
          <div className="text-xs text-muted-foreground">
            แสดง
            <div className="mt-1 flex flex-wrap gap-1">
              <Toggle on={showJobs} onClick={() => setShowJobs((v) => !v)}>
                <Wrench className="h-3 w-3" /> ใบงาน
              </Toggle>
              <Toggle on={showTraining} onClick={() => setShowTraining((v) => !v)}>
                <GraduationCap className="h-3 w-3" /> อบรม
              </Toggle>
              <Toggle on={showClosed} onClick={() => setShowClosed((v) => !v)}>
                งานที่ปิดแล้ว
              </Toggle>
              {self ? null : (
                <Toggle on={showInactive} onClick={() => setShowInactive((v) => !v)}>
                  ช่างพักงาน
                </Toggle>
              )}
              <Toggle on={showDaysOff} onClick={() => setShowDaysOff((v) => !v)}>
                <CalendarOff className="h-3 w-3" /> วันหยุด/ลา
              </Toggle>
            </div>
          </div>
        </div>

        {/* Who is on the calendar right now, each one a tap away from removal. */}
        {ticked.length && !self ? (
          <div className="mt-3 flex flex-wrap items-center gap-1 border-t border-border pt-3">
            {ticked.map((id) => {
              const t = techById.get(id);
              if (!t) return null;
              return (
                <span
                  key={id}
                  className="inline-flex items-center gap-1 rounded-full py-0.5 pl-3 pr-1 text-xs font-medium"
                  style={{ backgroundColor: techColor(t), color: textOn(techColor(t)) }}
                >
                  {shortName(t)}
                  <button
                    type="button"
                    onClick={() => toggle(id)}
                    aria-label={`เอา ${t.name} ออกจากตัวกรอง`}
                    className="rounded-full p-0.5 hover:bg-black/15"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </span>
              );
            })}
            <button
              type="button"
              onClick={() => setPicked([])}
              className="ml-1 text-xs text-muted-foreground underline-offset-2 hover:underline"
            >
              ล้างทั้งหมด
            </button>
          </div>
        ) : null}
      </div>

      {shown.size === 0 ? (
        <div className="rounded-lg border border-dashed border-border py-10 text-center text-sm text-muted-foreground">
          <CalendarDays className="mx-auto mb-2 h-6 w-6" />
          ไม่มีช่างตามตัวกรองนี้
        </div>
      ) : (
        <MonthCalendar
          items={items}
          tall
          weekViewKey="tech-cal.view"
          offDays={offDays}
          dayView={(date) => (
            <DayView
              date={date}
              people={rowsPeople}
              entries={visible}
              teamName={teamName}
              daysOff={shownDaysOff}
            />
          )}
        />
      )}

      <DaysOffDialog
        open={daysOffOpen}
        onClose={() => setDaysOffOpen(false)}
        daysOff={daysOff}
        techById={techById}
      />

      <TechnicianPicker
        open={pickerOpen}
        onClose={() => setPickerOpen(false)}
        people={teamPeople}
        teamName={teamName}
        ticked={ticked}
        onChange={setPicked}
      />
    </div>
  );
}

/**
 * Tick the technicians to show. Typing narrows the list (name, nickname or
 * team); "เลือกทั้งหมด" ticks whatever the search left on screen, so "every
 * Solar person in ทีม B" is a search and one click.
 */
function TechnicianPicker({
  open,
  onClose,
  people,
  teamName,
  ticked,
  onChange,
}: {
  open: boolean;
  onClose: () => void;
  people: Tech[];
  teamName: Map<string, string>;
  ticked: string[];
  onChange: (next: string[]) => void;
}) {
  const [q, setQ] = useState("");
  const set = useMemo(() => new Set(ticked), [ticked]);
  const matches = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!s) return people;
    return people.filter((t) =>
      [t.name, t.nickname, t.team_id ? teamName.get(t.team_id) : "ยังไม่มีทีม"]
        .filter(Boolean)
        .some((v) => (v as string).toLowerCase().includes(s))
    );
  }, [people, q, teamName]);
  const allMatchesTicked = matches.length > 0 && matches.every((t) => set.has(t.id));

  const toggle = (id: string) =>
    onChange(set.has(id) ? ticked.filter((x) => x !== id) : [...ticked, id]);
  const tickMatches = () => {
    const next = new Set(ticked);
    if (allMatchesTicked) matches.forEach((t) => next.delete(t.id));
    else matches.forEach((t) => next.add(t.id));
    onChange([...next]);
  };

  return (
    <Modal open={open} onClose={onClose} title="เลือกช่าง" description="ไม่ติ๊กใครเลย = แสดงทุกคน">
      <div className="space-y-3">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="ค้นหาชื่อ ชื่อเล่น หรือทีม…"
            className="pl-9"
            autoFocus
          />
        </div>
        <div className="flex items-center justify-between text-xs">
          <span className="text-muted-foreground">
            พบ {matches.length} คน · เลือกแล้ว {ticked.length} คน
          </span>
          <div className="flex gap-3">
            <button
              type="button"
              onClick={tickMatches}
              disabled={!matches.length}
              className="font-medium text-primary hover:underline disabled:opacity-50"
            >
              {allMatchesTicked ? "ยกเลิกที่ค้นเจอ" : "เลือกทั้งหมดที่ค้นเจอ"}
            </button>
            <button
              type="button"
              onClick={() => onChange([])}
              disabled={!ticked.length}
              className="text-muted-foreground hover:underline disabled:opacity-50"
            >
              ล้าง
            </button>
          </div>
        </div>
        <ul className="max-h-[55vh] divide-y divide-border overflow-y-auto rounded-md border border-border">
          {matches.length === 0 ? (
            <li className="px-3 py-6 text-center text-sm text-muted-foreground">ไม่พบช่างที่ค้นหา</li>
          ) : (
            matches.map((t) => {
              const on = set.has(t.id);
              return (
                <li key={t.id}>
                  <label className="flex cursor-pointer items-center gap-3 px-3 py-2 hover:bg-muted/40">
                    <input
                      type="checkbox"
                      checked={on}
                      onChange={() => toggle(t.id)}
                      className="h-4 w-4 accent-primary"
                    />
                    {/* The nickname is what the crew go by; the full name sits
                        beside it so two people with one nickname can be told apart. */}
                    <span
                      className="h-3 w-3 shrink-0 rounded-full"
                      style={{ backgroundColor: techColor(t) }}
                      aria-hidden
                    />
                    <span className={cn("min-w-0 flex-1 truncate text-sm", !t.active && "text-muted-foreground")}>
                      <span className="font-medium">{shortName(t)}</span>
                      {t.nickname ? (
                        <span className="ml-1.5 text-xs text-muted-foreground">{t.name}</span>
                      ) : null}
                      {!t.active ? <span className="text-xs text-muted-foreground"> · พักงาน</span> : null}
                    </span>
                    <span className="shrink-0 text-xs text-muted-foreground">
                      {t.team_id && teamName.has(t.team_id) ? teamName.get(t.team_id) : "ยังไม่มีทีม"}
                    </span>
                  </label>
                </li>
              );
            })
          )}
        </ul>
        <div className="flex justify-end">
          <Button type="button" onClick={onClose}>
            <Check className="h-4 w-4" /> เสร็จ
          </Button>
        </div>
      </div>
    </Modal>
  );
}

const toMin = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
};
const hhmm = (min: number) =>
  `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;

/** One booking drawn on one person's row of one day. */
type Bar = {
  key: string;
  href: string | null;
  label: string;
  status: string;
  closed: boolean;
  /** Minutes from midnight; continuing bookings run to the day's edges. */
  from: number;
  to: number;
  /** Whether from/to are real times (they decide how wide the day is drawn). */
  timedFrom: boolean;
  timedTo: boolean;
  time: string;
  lane: number;
};

/** Where a booking sits on `date`, and the time to print on it. */
function barFor(e: CalEntry, date: string): Omit<Bar, "lane"> {
  const days = spanDays(e.start, e.end);
  const first = date === e.start;
  const last = date === days[days.length - 1];
  const nth = days.length > 1 ? ` (วันที่ ${days.indexOf(date) + 1}/${days.length})` : "";
  const base = {
    key: e.id,
    href: e.href,
    label: e.label + nth,
    status: e.statusLabel,
    closed: e.closed,
  };
  const s = first && e.startTime ? toMin(e.startTime) : null;
  const t = last && e.endTime ? toMin(e.endTime) : null;
  // Nothing timed on this day: a whole-day booking.
  if (s === null && t === null && first && last) {
    return { ...base, from: 0, to: 24 * 60, timedFrom: false, timedTo: false, time: "ทั้งวัน" };
  }
  const from = s ?? 0;
  // No end time: a one-hour block, labelled with the start only.
  let to = t ?? (last ? from + 60 : 24 * 60);
  if (to <= from) to = Math.min(from + 30, 24 * 60);
  const left = s !== null ? e.startTime! : "…";
  const right = t !== null ? e.endTime! : last ? "" : "…";
  const time = left === "…" && right === "…" ? "ทั้งวัน" : right ? `${left}–${right}` : left;
  return { ...base, from, to, timedFrom: s !== null, timedTo: t !== null || (last && s !== null), time };
}

/**
 * One day, one row per technician — everyone the filters show, booked or not,
 * so the free ones are as plain to see as the busy ones. Each booking is a bar
 * in that person's colour, placed by its time; two at once stack.
 */
/** A day-view bar: a link to its job, or the same box when it has no page. */
function BarBox({
  href,
  ...props
}: {
  href: string | null;
  title: string;
  className: string;
  style: React.CSSProperties;
  children: React.ReactNode;
}) {
  return href ? <Link href={href} {...props} /> : <div {...props} />;
}

function DayView({
  date,
  people,
  entries,
  teamName,
  daysOff,
}: {
  date: string;
  people: Tech[];
  entries: (CalEntry & { on: Tech[] })[];
  teamName: Map<string, string>;
  daysOff: DayOff[];
}) {
  const covering = daysOff.filter((d) => d.start <= date && date <= d.end);
  const holidays = covering.filter((d) => !d.technicianId);
  const leaveOf = (id: string) => covering.filter((d) => d.technicianId === id);
  const rows = useMemo(() => {
    const today = entries.filter((e) => spanDays(e.start, e.end).includes(date));
    return people.map((p) => {
      const bars = today
        .filter((e) => e.on.some((t) => t.id === p.id))
        .map((e) => barFor(e, date))
        .sort((a, b) => a.from - b.from || b.to - a.to);
      // Lanes: each bar takes the first lane free by its start.
      const ends: number[] = [];
      const laid: Bar[] = bars.map((b) => {
        let lane = ends.findIndex((end) => end <= b.from);
        if (lane === -1) lane = ends.length;
        ends[lane] = b.to;
        return { ...b, lane };
      });
      return { person: p, bars: laid, lanes: Math.max(1, ends.length) };
    });
  }, [entries, people, date]);

  // The hours drawn: 07–19, widened to take in every real time on the day.
  const all = rows.flatMap((r) => r.bars);
  const lo = Math.min(7 * 60, ...all.filter((b) => b.timedFrom).map((b) => b.from));
  const hi = Math.max(19 * 60, ...all.filter((b) => b.timedTo).map((b) => b.to));
  const startH = Math.max(0, Math.floor(lo / 60));
  const endH = Math.min(24, Math.ceil(hi / 60));
  const span = (endH - startH) * 60;
  const pct = (min: number) =>
    (Math.min(Math.max(min - startH * 60, 0), span) / span) * 100;
  const hours = Array.from({ length: endH - startH + 1 }, (_, i) => startH + i);

  const busy = rows.filter((r) => r.bars.length).length;
  const onLeave = rows.filter((r) => !r.bars.length && leaveOf(r.person.id).length).length;
  // On a holiday, nobody without work is "free" — they are off.
  const freeWord = holidays.length ? "หยุด" : "ว่าง";
  const now = new Date();
  const isToday = date === format(now, "yyyy-MM-dd");
  const nowMin = now.getHours() * 60 + now.getMinutes();

  const LANE = 36;
  return (
    <div>
      {holidays.length ? (
        <div className="mb-2 flex items-center gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">
          <CalendarOff className="h-4 w-4 shrink-0" />
          วันหยุด: {holidays.map((h) => h.title || "วันหยุด").join(", ")}
        </div>
      ) : null}
      <div className="mb-2 text-xs text-muted-foreground">
        มีงาน {busy} คน{onLeave ? ` · ลา ${onLeave} คน` : ""} · {freeWord} {rows.length - busy - onLeave} คน
      </div>
      <div className="overflow-x-auto">
        <div className="min-w-[900px]">
          <div className="grid grid-cols-[210px_1fr] border-b border-border">
            <div className="py-1 text-[11px] text-muted-foreground">ช่าง ({rows.length})</div>
            <div className="relative h-6">
              {hours.map((h) => (
                <span
                  key={h}
                  className="absolute top-1 -translate-x-1/2 text-[10px] text-muted-foreground first:translate-x-0 last:-translate-x-full"
                  style={{ left: `${pct(h * 60)}%` }}
                >
                  {String(h).padStart(2, "0")}:00
                </span>
              ))}
            </div>
          </div>
          {rows.map(({ person: p, bars, lanes }) => {
            const color = techColor(p);
            const leave = leaveOf(p.id);
            return (
              <div key={p.id} className="grid grid-cols-[210px_1fr] border-b border-border last:border-b-0">
                <div className="flex min-w-0 items-center gap-2 py-1.5 pr-2">
                  <span
                    className="shrink-0 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold"
                    style={{ backgroundColor: color, color: textOn(color) }}
                  >
                    {shortName(p)}
                  </span>
                  {/* Free that day: said right by the name, where the eye lands
                      when looking for someone to send. */}
                  {leave.length ? (
                    <span
                      className="shrink-0 rounded-full border border-amber-600/30 bg-amber-100 px-1.5 py-px text-[10px] font-medium text-amber-800 dark:bg-amber-950/60 dark:text-amber-300"
                      title={leave.map((l) => l.title || "ลา").join(", ")}
                    >
                      ลา
                    </span>
                  ) : bars.length === 0 ? (
                    holidays.length ? (
                      <span className="shrink-0 rounded-full border border-red-600/30 bg-red-100 px-1.5 py-px text-[10px] font-medium text-red-700 dark:bg-red-950/60 dark:text-red-400">
                        หยุด
                      </span>
                    ) : (
                      <span className="shrink-0 rounded-full border border-green-600/30 bg-green-100 px-1.5 py-px text-[10px] font-medium text-green-700 dark:bg-green-950/60 dark:text-green-400">
                        ว่าง
                      </span>
                    )
                  ) : null}
                  <div className="min-w-0 text-[11px] leading-tight text-muted-foreground">
                    {p.nickname ? <div className="truncate">{p.name}</div> : null}
                    {/* The team, when there is one; no line for "no team". */}
                    {(() => {
                      const line = [
                        p.team_id ? teamName.get(p.team_id) : undefined,
                        p.active ? undefined : "พักงาน",
                      ]
                        .filter(Boolean)
                        .join(" · ");
                      return line ? <div className="truncate">{line}</div> : null;
                    })()}
                  </div>
                </div>
                <div className="relative" style={{ height: lanes * LANE + 8 }}>
                  {hours.map((h) => (
                    <span
                      key={h}
                      className="absolute inset-y-0 border-l border-border/60"
                      style={{ left: `${pct(h * 60)}%` }}
                    />
                  ))}
                  {leave.length ? (
                    // On leave: the whole day is banded, with why, under any
                    // work they are still booked on (worth a second look).
                    <div className="absolute inset-0 flex items-center bg-amber-100/70 px-2 text-xs text-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
                      ลา · {leave.map((l) => l.title || "ลา").join(", ")}
                    </div>
                  ) : null}
                  {isToday && nowMin >= startH * 60 && nowMin <= endH * 60 ? (
                    <span
                      className="absolute inset-y-0 z-10 border-l-2 border-red-500"
                      style={{ left: `${pct(nowMin)}%` }}
                      title={`ตอนนี้ ${hhmm(nowMin)}`}
                    />
                  ) : null}
                  {bars.map((b) => (
                    <BarBox
                      key={b.key}
                      href={b.href}
                      title={`${b.time} · ${b.label} — ${b.status}`}
                      className={cn(
                        "absolute overflow-hidden rounded px-1.5 py-0.5 text-[11px] leading-tight shadow-sm hover:ring-2 hover:ring-foreground/40",
                        b.closed && "opacity-60"
                      )}
                      style={{
                        top: 4 + b.lane * LANE,
                        height: LANE - 4,
                        left: `${pct(b.from)}%`,
                        width: `max(${pct(b.to) - pct(b.from)}%, 72px)`,
                        backgroundColor: color,
                        color: textOn(color),
                      }}
                    >
                      <div className="truncate font-semibold">
                        {b.time} · {b.status}
                      </div>
                      <div className="truncate">{b.label}</div>
                    </BarBox>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

const fmtYmd = (ymd: string, pattern = "EEE d MMM yyyy") => {
  const [y, m, d] = ymd.split("-").map(Number);
  if (!y || !m || !d) return ymd;
  return format(new Date(y, m - 1, d), pattern, { locale: th });
};
const fmtRange = (a: string, b: string) => (a === b ? fmtYmd(a) : `${fmtYmd(a)} – ${fmtYmd(b)}`);

/** The largest file the import takes — the server refuses anything near 1MB. */
const MAX_UPLOAD = 900 * 1024;

/**
 * Holidays and leave: import them from the Excel template, see what is
 * stored, take a wrong one out. Importing checks the whole file first and
 * shows every row — with its dates written out, so a day and month swapped
 * are caught — before anything is saved.
 */
function DaysOffDialog({
  open,
  onClose,
  daysOff,
  techById,
}: {
  open: boolean;
  onClose: () => void;
  daysOff: DayOff[];
  techById: Map<string, Tech>;
}) {
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);
  const [pending, startTransition] = useTransition();
  const [fileName, setFileName] = useState("");
  const [preview, setPreview] = useState<DayOffPreviewRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [showPast, setShowPast] = useState(false);

  const today = format(new Date(), "yyyy-MM-dd");
  const listed = daysOff
    .filter((d) => showPast || d.end >= today)
    .sort((a, b) => a.start.localeCompare(b.start) || (a.technicianId ? 1 : 0) - (b.technicianId ? 1 : 0));
  const pastCount = daysOff.filter((d) => d.end < today).length;

  const fresh = preview?.filter((r) => !r.error && !r.duplicate) ?? [];
  const dupes = preview?.filter((r) => !r.error && r.duplicate).length ?? 0;
  const bad = preview?.filter((r) => r.error).length ?? 0;

  function reset() {
    setPreview(null);
    setFileName("");
    setError(null);
    if (fileRef.current) fileRef.current.value = "";
  }

  function check(file: File | undefined) {
    setError(null);
    setNotice(null);
    setPreview(null);
    if (!file) return;
    setFileName(file.name);
    if (!/\.xlsx$/i.test(file.name)) return setError("ใช้ไฟล์ .xlsx (บันทึกจาก Excel เป็น Excel Workbook)");
    if (file.size > MAX_UPLOAD) return setError("ไฟล์ใหญ่เกินไป (เกิน 900KB)");
    const fd = new FormData();
    fd.set("file", file);
    startTransition(async () => {
      const res = await previewDaysOff(fd);
      if (!res.ok) return setError(res.error);
      setPreview(res.rows);
    });
  }

  function save() {
    if (!fresh.length) return;
    startTransition(async () => {
      const res = await saveDaysOff(
        fresh.map((r) => ({ start: r.start, end: r.end, title: r.title, techIds: r.techIds }))
      );
      if (!res.ok) return setError(res.error);
      reset();
      setNotice(
        `บันทึกแล้ว ${res.added} รายการ` + (res.skipped ? ` (ข้าม ${res.skipped} ที่มีอยู่แล้ว)` : "")
      );
      router.refresh();
    });
  }

  function remove(d: DayOff) {
    const who = d.technicianId ? techById.get(d.technicianId) : null;
    const what = `${d.title || (who ? "ลา" : "วันหยุด")} ${fmtRange(d.start, d.end)}${who ? ` — ${shortName(who)}` : ""}`;
    if (!confirm(`ลบ "${what}"?`)) return;
    startTransition(async () => {
      const res = await deleteDayOff(d.id);
      if (!res.ok) return setError(res.error);
      router.refresh();
    });
  }

  return (
    <Modal
      open={open}
      onClose={() => {
        reset();
        setNotice(null);
        onClose();
      }}
      title="วันหยุดและวันลา"
      description="วันหยุดบริษัท/นักขัตฤกษ์ (ช่องช่างว่าง = ทุกคน) และวันลาของช่างแต่ละคน"
      size="lg"
    >
      <div className="space-y-4">
        <div className="rounded-md border border-border p-3">
          <div className="mb-2 text-sm font-medium">นำเข้าจาก Excel</div>
          <ol className="mb-3 list-decimal space-y-0.5 pl-5 text-xs text-muted-foreground">
            <li>ดาวน์โหลดแม่แบบ แล้วกรอกในชีต “ข้อมูล” (ดูตัวอย่างและคำอธิบายได้ในชีตถัดไป)</li>
            <li>วันที่ใส่แบบ วว-ดด-ปปปป · ช่องช่างว่าง = วันหยุดของทุกคน · ใส่ชื่อ = วันลาของคนนั้น</li>
            <li>เลือกไฟล์ ตรวจรายการ แล้วกดบันทึก — นำเข้าไฟล์เดิมซ้ำจะไม่เพิ่มรายการซ้ำ</li>
          </ol>
          <div className="flex flex-wrap items-center gap-2">
            <a
              href="/templates/technician-days-off.xlsx"
              download
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border px-3 text-sm hover:bg-muted"
            >
              <Download className="h-4 w-4" /> แม่แบบ Excel
            </a>
            <input
              ref={fileRef}
              type="file"
              accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              className="hidden"
              onChange={(e) => check(e.target.files?.[0])}
            />
            <Button type="button" size="sm" onClick={() => fileRef.current?.click()} disabled={pending}>
              <Upload className="h-4 w-4" /> เลือกไฟล์…
            </Button>
            {fileName ? <span className="truncate text-xs text-muted-foreground">{fileName}</span> : null}
            {pending ? <span className="text-xs text-muted-foreground">กำลังทำงาน…</span> : null}
          </div>
          {error ? (
            <p className="mt-3 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950/40 dark:text-red-300">
              {error}
            </p>
          ) : null}
          {notice ? (
            <p className="mt-3 rounded-md bg-green-50 px-3 py-2 text-sm text-green-700 dark:bg-green-950/40 dark:text-green-300">
              {notice}
            </p>
          ) : null}

          {preview ? (
            <div className="mt-3">
              <div className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                <span className="font-medium text-green-700 dark:text-green-400">ใหม่ {fresh.length}</span>
                {dupes ? <span className="text-muted-foreground">มีอยู่แล้ว {dupes}</span> : null}
                {bad ? <span className="font-medium text-red-600">ผิด {bad} (จะไม่ถูกบันทึก)</span> : null}
              </div>
              <div className="max-h-72 overflow-auto rounded-md border border-border">
                <table className="w-full text-xs">
                  <thead className="sticky top-0 bg-muted text-left text-muted-foreground">
                    <tr>
                      <th className="px-2 py-1.5 font-medium">แถว</th>
                      <th className="px-2 py-1.5 font-medium">วันที่</th>
                      <th className="px-2 py-1.5 font-medium">รายการ</th>
                      <th className="px-2 py-1.5 font-medium">ใคร</th>
                      <th className="px-2 py-1.5 font-medium">สถานะ</th>
                    </tr>
                  </thead>
                  <tbody>
                    {preview.map((r) => (
                      <tr key={r.row} className={cn("border-t border-border", r.error && "bg-red-50/60 dark:bg-red-950/20")}>
                        <td className="px-2 py-1.5 text-muted-foreground">{r.row}</td>
                        <td className="whitespace-nowrap px-2 py-1.5">
                          {r.error && !/^\d{4}-\d{2}-\d{2}$/.test(r.start) ? r.start || "—" : fmtRange(r.start, r.end || r.start)}
                        </td>
                        <td className="px-2 py-1.5">{r.title || <span className="text-muted-foreground">—</span>}</td>
                        <td className="px-2 py-1.5">{r.who}</td>
                        <td className="px-2 py-1.5">
                          {r.error ? (
                            <span className="text-red-600">{r.error}</span>
                          ) : r.duplicate ? (
                            <span className="text-muted-foreground">มีอยู่แล้ว</span>
                          ) : (
                            <span className="text-green-700 dark:text-green-400">ใหม่</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="mt-3 flex justify-end gap-2">
                <Button type="button" variant="outline" size="sm" onClick={reset} disabled={pending}>
                  ยกเลิก
                </Button>
                <Button type="button" size="sm" onClick={save} disabled={pending || !fresh.length}>
                  <Check className="h-4 w-4" /> บันทึก {fresh.length} รายการ
                </Button>
              </div>
            </div>
          ) : null}
        </div>

        <div>
          <div className="mb-2 flex items-center justify-between gap-2">
            <div className="text-sm font-medium">
              ที่บันทึกไว้ <span className="font-normal text-muted-foreground">({listed.length})</span>
            </div>
            {pastCount ? (
              <button
                type="button"
                onClick={() => setShowPast((v) => !v)}
                className="text-xs text-muted-foreground underline-offset-2 hover:underline"
              >
                {showPast ? "ซ่อนที่ผ่านมาแล้ว" : `แสดงที่ผ่านมาแล้ว (${pastCount})`}
              </button>
            ) : null}
          </div>
          {listed.length === 0 ? (
            <p className="rounded-md border border-dashed border-border py-6 text-center text-sm text-muted-foreground">
              ยังไม่มีวันหยุดหรือวันลา{pastCount && !showPast ? "ที่จะมาถึง" : ""}
            </p>
          ) : (
            <ul className="max-h-72 divide-y divide-border overflow-auto rounded-md border border-border">
              {listed.map((d) => {
                const who = d.technicianId ? techById.get(d.technicianId) : null;
                return (
                  <li key={d.id} className="flex items-center gap-3 px-3 py-2 text-sm">
                    <span
                      className={cn(
                        "shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium",
                        d.technicianId
                          ? "bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300"
                          : "bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-300"
                      )}
                    >
                      {d.technicianId ? "ลา" : "วันหยุด"}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="truncate">{d.title || (d.technicianId ? "ลา" : "วันหยุด")}</div>
                      <div className="text-xs text-muted-foreground">{fmtRange(d.start, d.end)}</div>
                    </div>
                    {who ? (
                      <span
                        className="shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold"
                        style={{ backgroundColor: techColor(who), color: textOn(techColor(who)) }}
                      >
                        {shortName(who)}
                      </span>
                    ) : d.technicianId ? null : (
                      <span className="shrink-0 text-xs text-muted-foreground">ทุกคน</span>
                    )}
                    <button
                      type="button"
                      onClick={() => remove(d)}
                      disabled={pending}
                      aria-label="ลบ"
                      title="ลบ"
                      className="shrink-0 rounded p-1 text-muted-foreground hover:bg-muted hover:text-destructive disabled:opacity-50"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </Modal>
  );
}

function Toggle({
  on,
  onClick,
  children,
}: {
  on: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={cn(
        "inline-flex items-center gap-1 rounded-full border px-3 py-1 text-xs font-medium transition-colors",
        on
          ? "border-primary bg-primary/10 text-primary"
          : "border-border bg-card text-muted-foreground hover:bg-muted"
      )}
    >
      {children}
    </button>
  );
}
