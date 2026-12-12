"use client";

import { useMemo, useState } from "react";
import {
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

/** One job or course, with everyone on it. Built by the page. */
export type CalEntry = {
  id: string;
  kind: "wo" | "training";
  /** First and last day, YYYY-MM-DD in Bangkok time. */
  start: string;
  end: string;
  href: string;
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
type Tech = {
  id: string;
  name: string;
  nickname: string | null;
  team_id: string | null;
  active: boolean;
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
const fullName = (t: Tech) => (t.nickname ? `${t.name} (${t.nickname})` : t.name);

export function TechnicianCalendar({
  technicians,
  teams,
  entries,
}: {
  technicians: Tech[];
  teams: Team[];
  entries: CalEntry[];
}) {
  // Team, people and board are what people come back to — remembered here.
  const [team, setTeam] = useStoredChoice<string>(
    "tech-cal.team",
    [ALL, NO_TEAM, ...teams.map((t) => t.id)],
    ALL
  );
  const [picked, setPicked] = useStoredList("tech-cal.techs");
  const [board, setBoard] = useStoredChoice<string>(
    "tech-cal.board",
    [ALL, ...SERVICE_BOARDS.map((b) => b.value)],
    ALL
  );
  const [showJobs, setShowJobs] = useState(true);
  const [showTraining, setShowTraining] = useState(true);
  const [showClosed, setShowClosed] = useState(true);
  const [showInactive, setShowInactive] = useState(false);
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
    () => new Set(ticked.length ? ticked : teamPeople.map((t) => t.id)),
    [ticked, teamPeople]
  );
  const toggle = (id: string) =>
    setPicked(ticked.includes(id) ? ticked.filter((x) => x !== id) : [...ticked, id]);

  const items = useMemo<CalendarItem[]>(() => {
    const out: CalendarItem[] = [];
    for (const e of entries) {
      if (e.kind === "wo" && !showJobs) continue;
      if (e.kind === "training" && !showTraining) continue;
      if (e.closed && !showClosed) continue;
      // Board is a property of jobs; courses are org-wide.
      if (board !== ALL && e.kind === "wo" && e.board !== board) continue;
      const on = e.people.filter((p) => shown.has(p));
      if (!on.length) continue;
      const names = on
        .map((p) => techById.get(p))
        .filter((t): t is Tech => !!t)
        .map(shortName)
        .join(", ");
      const sub = [e.statusLabel, names, e.site].filter(Boolean).join(" · ");
      const days = spanDays(e.start, e.end);
      days.forEach((date, i) =>
        out.push({
          id: `${e.id}-${date}`,
          date,
          href: e.href,
          label: days.length > 1 ? `${e.label} (วันที่ ${i + 1}/${days.length})` : e.label,
          // The day cell answers "who is out that day": the people on it,
          // narrowed to the ones the filter shows. The job number stays in the
          // label, which the tooltip and the day's list underneath both show.
          chip: e.kind === "training" ? `อบรม: ${names}` : names,
          sub,
          tone: e.tone,
        })
      );
    }
    return out.sort((a, b) => a.date.localeCompare(b.date));
  }, [entries, showJobs, showTraining, showClosed, board, shown, techById]);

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
      <PageHeader
        title="ปฏิทินช่าง"
        subtitle="ดูงานและการอบรมของช่างแต่ละคน หรือทั้งทีม ตามวันที่นัดหมาย"
      />

      <div className="mb-4 rounded-lg border border-border bg-card p-4 shadow-sm">
        <div className="mb-3 flex items-center gap-2 text-sm font-medium">
          <Filter className="h-4 w-4 text-primary" /> ตัวกรอง
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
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
              <Toggle on={showInactive} onClick={() => setShowInactive((v) => !v)}>
                ช่างพักงาน
              </Toggle>
            </div>
          </div>
        </div>

        {/* Who is on the calendar right now, each one a tap away from removal. */}
        {ticked.length ? (
          <div className="mt-3 flex flex-wrap items-center gap-1 border-t border-border pt-3">
            {ticked.map((id) => {
              const t = techById.get(id);
              if (!t) return null;
              return (
                <span
                  key={id}
                  className="inline-flex items-center gap-1 rounded-full border border-primary bg-primary/10 py-0.5 pl-3 pr-1 text-xs font-medium text-primary"
                >
                  {shortName(t)}
                  <button
                    type="button"
                    onClick={() => toggle(id)}
                    aria-label={`เอา ${t.name} ออกจากตัวกรอง`}
                    className="rounded-full p-0.5 hover:bg-primary/20"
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
        <MonthCalendar items={items} tall />
      )}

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
                    <span className={cn("min-w-0 flex-1 truncate text-sm", !t.active && "text-muted-foreground")}>
                      {fullName(t)}
                      {!t.active ? " · พักงาน" : ""}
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
