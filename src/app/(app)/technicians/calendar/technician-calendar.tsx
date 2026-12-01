"use client";

import { useMemo, useState } from "react";
import { CalendarDays, Filter, GraduationCap, UsersRound, Wrench } from "lucide-react";
import { PageHeader } from "@/components/app/page-header";
import { Select } from "@/components/ui/select";
import { Combobox } from "@/components/ui/combobox";
import { MonthCalendar, type CalendarItem } from "@/components/app/month-calendar";
import { SERVICE_BOARDS } from "@/lib/departments";
import { useStoredChoice } from "@/lib/use-stored-choice";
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
/** A booking longer than this is drawn on its first month only — a typo'd end date must not paint a year. */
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
}: {
  technicians: Tech[];
  teams: Team[];
  entries: CalEntry[];
}) {
  // The three choices people come back to are remembered in this browser.
  const [team, setTeamRaw] = useStoredChoice(
    "tech-cal.team",
    [ALL, NO_TEAM, ...teams.map((t) => t.id)],
    ALL
  );
  const [techPick, setTech] = useStoredChoice("tech-cal.tech", technicians.map((t) => t.id), "");
  const [board, setBoard] = useStoredChoice<string>(
    "tech-cal.board",
    [ALL, ...SERVICE_BOARDS.map((b) => b.value)],
    ALL
  );
  const [showJobs, setShowJobs] = useState(true);
  const [showTraining, setShowTraining] = useState(true);
  const [showClosed, setShowClosed] = useState(true);
  const [showInactive, setShowInactive] = useState(false);

  const teamName = useMemo(() => new Map(teams.map((t) => [t.id, t.name])), [teams]);
  const techById = useMemo(() => new Map(technicians.map((t) => [t.id, t])), [technicians]);

  /** The people the team choice allows, before a single person is picked. */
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
  // A remembered person who is not in the chosen team does not narrow it.
  const tech = techPick && teamPeople.some((t) => t.id === techPick) ? techPick : "";
  const setTeam = (v: string) => {
    setTeamRaw(v);
    setTech("");
  };

  const shown = useMemo(
    () => new Set(tech ? [tech] : teamPeople.map((t) => t.id)),
    [tech, teamPeople]
  );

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
          sub,
          tone: e.tone,
        })
      );
    }
    return out.sort((a, b) => a.date.localeCompare(b.date));
  }, [entries, showJobs, showTraining, showClosed, board, shown, techById]);

  const techOptions = teamPeople.map((t) => ({
    value: t.id,
    label: t.nickname ? `${t.name} (${t.nickname})` : t.name,
    hint: t.team_id ? teamName.get(t.team_id) : "ยังไม่มีทีม",
  }));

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
            <Combobox
              className="mt-1"
              value={tech}
              onChange={setTech}
              options={techOptions}
              placeholder={team === ALL ? "ทุกคน — พิมพ์ชื่อเพื่อเลือก" : "ทุกคนในทีม — พิมพ์ชื่อเพื่อเลือก"}
              emptyText="ไม่พบช่าง"
            />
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

        {/* The team's people, one tap from looking at just one of them. */}
        {team !== ALL && teamPeople.length ? (
          <div className="mt-3 flex flex-wrap items-center gap-1 border-t border-border pt-3">
            <UsersRound className="mr-1 h-4 w-4 text-muted-foreground" />
            <Toggle on={!tech} onClick={() => setTech("")}>
              ทั้งทีม ({teamPeople.length})
            </Toggle>
            {teamPeople.map((t) => (
              <Toggle key={t.id} on={tech === t.id} onClick={() => setTech(tech === t.id ? "" : t.id)}>
                {shortName(t)}
              </Toggle>
            ))}
          </div>
        ) : null}
      </div>

      {shown.size === 0 ? (
        <div className="rounded-lg border border-dashed border-border py-10 text-center text-sm text-muted-foreground">
          <CalendarDays className="mx-auto mb-2 h-6 w-6" />
          ไม่มีช่างตามตัวกรองนี้
        </div>
      ) : (
        <MonthCalendar items={items} />
      )}
    </div>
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
