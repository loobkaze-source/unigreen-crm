"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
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
  ChevronRight,
  Construction,
  Filter,
  LayoutGrid,
  GraduationCap,
  House,
  Search,
  UsersRound,
  Wrench,
  X,
} from "lucide-react";
import { PageHeader } from "@/components/app/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Modal, ModalFooter } from "@/components/ui/modal";
import { MonthCalendar, type CalendarItem } from "@/components/app/month-calendar";
import { SERVICE_BOARDS } from "@/lib/departments";
import { useStoredChoice, useStoredList } from "@/lib/use-stored-choice";
import { cn } from "@/lib/utils";
import { standbyLabel } from "@/lib/standby";
import { techColor, textOn } from "@/lib/technician-colors";
import {
  deleteDayOff,
  previewDaysOff,
  saveDaysOff,
  type DayOffPreviewRow,
} from "./actions";
import { entryDays, shortName, spanDays, teamNames } from "./cal-days";
import { StandbyDialog } from "./standby-dialog";
import { TechCards } from "./tech-cards";

/** One job, activity (meeting, course, exam) or site-duty, with everyone on it. Built by the page. */
export type CalEntry = {
  id: string;
  kind: "wo" | "activity" | "duty";
  /** First and last day, YYYY-MM-DD in Bangkok time. */
  start: string;
  end: string;
  /** "HH:MM" Bangkok on the first day / last day; null when not set. */
  startTime: string | null;
  endTime: string | null;
  /** Null when there is no page to open (an activity, on ปฏิทินของฉัน). */
  href: string | null;
  label: string;
  statusLabel: string;
  /** What a day cell says before the names; an activity says which kind it is. */
  chip?: string;
  tone: CalendarItem["tone"];
  /** Finished or cancelled job; activity already held. */
  closed: boolean;
  board: string | null;
  site: string | null;
  /** Technician ids — owner and crew, or the people on the activity. */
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
/** Days someone is at home but ready to go to a site. */
export type Standby = {
  id: string;
  technicianId: string;
  /** YYYY-MM-DD, first and last day. */
  start: string;
  end: string;
  note: string;
};
export type CalTech = Tech;
export type CalTeam = Team;
type Tech = {
  id: string;
  name: string;
  nickname: string | null;
  /** Every team they are in; empty for none. */
  team_ids: string[];
  active: boolean;
  /** Picked on the กองช่าง page; techColor fills in while it is null. */
  color: string | null;
};
type Team = { id: string; name: string };

const ALL = "all";
const NO_TEAM = "none";
export function TechnicianCalendar({
  technicians,
  teams,
  entries,
  daysOff,
  standby,
  selfId = null,
  readOnly = false,
  canEditDaysOff = false,
  canEditStandby = false,
}: {
  technicians: Tech[];
  teams: Team[];
  entries: CalEntry[];
  daysOff: DayOff[];
  standby: Standby[];
  /**
   * ปฏิทินของฉัน: the one technician whose calendar this is. The team and
   * people pickers and the days-off editor go; the rest works as before.
   */
  selfId?: string | null;
  /** คิวงานช่าง: everyone's calendar, only to look at. */
  readOnly?: boolean;
  /** The วันหยุด/วันลา editor, for admins; the server actions hold the same rule. */
  canEditDaysOff?: boolean;
  /** The Stand by editor, for admins and dispatchers; held to by the server actions too. */
  canEditStandby?: boolean;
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
  /** One calendar for everyone, or a card with a small one for each person. */
  const [layout, setLayout] = useStoredChoice("tech-cal.layout", ["calendar", "cards"] as const, "calendar");
  const cards = !self && layout === "cards";
  const [showJobs, setShowJobs] = useState(true);
  const [showActivities, setShowActivities] = useState(true);
  const [showDuty, setShowDuty] = useState(true);
  const [showClosed, setShowClosed] = useState(true);
  const [showInactive, setShowInactive] = useState(false);
  const [showDaysOff, setShowDaysOff] = useState(true);
  const [showStandby, setShowStandby] = useState(true);
  const [standbyOpen, setStandbyOpen] = useState(false);
  const [daysOffOpen, setDaysOffOpen] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  /** A phone keeps the filters folded away, so the calendar is on the first screen. */
  const [filtersOpen, setFiltersOpen] = useState(false);

  const teamName = useMemo(() => new Map(teams.map((t) => [t.id, t.name])), [teams]);
  const techById = useMemo(() => new Map(technicians.map((t) => [t.id, t])), [technicians]);

  /** The people the team choice allows, before anyone is ticked. */
  const teamPeople = useMemo(
    () =>
      technicians.filter((t) => {
        if (!showInactive && !t.active) return false;
        if (team === ALL) return true;
        if (team === NO_TEAM) return !teamNames(t, teamName);
        return t.team_ids.includes(team);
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
      if (e.kind === "activity" && !showActivities) continue;
      if (e.kind === "duty" && !showDuty) continue;
      if (e.closed && !showClosed) continue;
      // Board is a property of jobs; activities are org-wide.
      if (board !== ALL && e.kind === "wo" && e.board !== board) continue;
      const on = e.people
        .filter((p) => shown.has(p))
        .map((p) => techById.get(p))
        .filter((t): t is Tech => !!t);
      if (on.length) out.push({ ...e, on });
    }
    return out;
  }, [entries, showJobs, showActivities, showDuty, showClosed, board, shown, techById]);

  /** Everyone the filters show, in team order then by name — the day view's rows. */
  const rowsPeople = useMemo(() => {
    const teamOrder = new Map(teams.map((t, i) => [t.id, i]));
    // In several teams, they are listed with the first of them.
    const rank = (t: Tech) =>
      Math.min(teams.length, ...t.team_ids.map((id) => teamOrder.get(id) ?? teams.length));
    return technicians
      .filter((t) => shown.has(t.id))
      .sort((a, b) => rank(a) - rank(b) || shortName(a).localeCompare(shortName(b), "th"));
  }, [technicians, teams, shown]);

  const shownStandby = useMemo(() => (showStandby ? standby : []), [standby, showStandby]);
  const items = useMemo<CalendarItem[]>(() => {
    const out: CalendarItem[] = [];
    for (const e of visible) {
      const people = e.on;
      // On ปฏิทินของฉัน everything is the reader's own: their name on every
      // job says nothing, so it is left out of the line under the label too.
      const names = self ? "" : people.map(shortName).join(", ");
      const sub = [e.statusLabel, names].filter(Boolean).join(" · ");
      const days = entryDays(e);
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
          // One's own calendar asks "what have I got, and when" instead: no
          // tags, and the cell reads the time it starts (on the day it starts)
          // and then the label, which opens with the job number. Without a
          // time the cell falls back to the label by itself.
          people: self
            ? undefined
            : people.map((t) => ({ id: t.id, name: shortName(t), color: techColor(t) })),
          chip: self
            ? i === 0 && e.startTime
              ? `${e.startTime} ${e.label}`
              : undefined
            : e.kind === "activity"
              ? e.chip
              : e.kind === "duty"
                ? "Site-Duty:"
                : undefined,
          // A phone's month cell is dots, and neither the day's list under
          // it nor the week view draws `chip`: on one's own calendar this
          // line is where they say when, in the day view's own words.
          sub: self ? [barFor(e, date).time, sub].filter(Boolean).join(" · ") : sub,
          site: e.site ?? undefined,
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
              ? self
                ? {
                    // One's own leave: no name on it, and the cell reads the
                    // label, which already says what the leave is.
                    id: `off-${d.id}-${date}`,
                    date,
                    label: `${d.title ? `ลา · ${d.title}` : "ลา"}${nth}`,
                    tone: "warning",
                  }
                : {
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
    for (const s of shownStandby) {
      const tech = techById.get(s.technicianId);
      if (!tech || !shown.has(tech.id)) continue;
      const days = spanDays(s.start, s.end);
      days.forEach((date, i) =>
        out.push({
          id: `standby-${s.id}-${date}`,
          date,
          label:
            standbyLabel(s.note) +
            (self ? "" : ` — ${shortName(tech)}`) +
            (days.length > 1 ? ` (วันที่ ${i + 1}/${days.length})` : ""),
          chip: self ? undefined : "Stand by:",
          people: self ? undefined : [{ id: tech.id, name: shortName(tech), color: techColor(tech) }],
          tone: "success",
        })
      );
    }
    // Holidays, then leave, then stand by, then work: a full cell counts the
    // rest away, and how someone's day is must not be the part counted away. Leave is told
    // from a holiday by its tone: it does not always carry a person's tag.
    const rank = (it: CalendarItem) =>
      it.id.startsWith("standby-") ? 2 : !it.id.startsWith("off-") ? 3 : it.tone === "warning" ? 1 : 0;
    return out.sort((a, b) => a.date.localeCompare(b.date) || rank(a) - rank(b));
  }, [visible, daysOff, showDaysOff, shownStandby, techById, shown, self]);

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

  // What the folded panel says: every choice that is narrowing the calendar,
  // so a calendar with little on it explains itself without being opened.
  const hiddenKinds = [
    showJobs ? null : "ใบงาน",
    showActivities ? null : "กิจกรรม",
    showDuty ? null : "Site-Duty",
    showClosed ? null : "งานที่ปิดแล้ว",
    showDaysOff ? null : "วันหยุด/ลา",
    showStandby ? null : "Stand by",
  ].filter(Boolean);
  const filterSummary =
    [
      self || team === ALL ? null : team === NO_TEAM ? "ยังไม่มีทีม" : teamName.get(team),
      !self && ticked.length ? pickerSummary : null,
      board === ALL ? null : SERVICE_BOARDS.find((b) => b.value === board)?.label,
      hiddenKinds.length ? `ซ่อน ${hiddenKinds.join(", ")}` : null,
      !self && showInactive ? "รวมช่างพักงาน" : null,
    ]
      .filter(Boolean)
      .join(" · ") || "แสดงทั้งหมด";

  return (
    <div>
      {self ? (
        <PageHeader
          title="ปฏิทินของฉัน"
          subtitle="งาน ประชุม อบรม สอบ วันลาและ Stand by ของฉัน และวันหยุดบริษัท ตามวันที่นัดหมาย"
        />
      ) : (
        <PageHeader
          title={readOnly ? "คิวงานช่าง" : "ปฏิทินช่าง"}
          subtitle="ดูงาน ประชุม อบรม และสอบของช่างแต่ละคน หรือทั้งทีม ตามวันที่นัดหมาย"
        >
          {canEditStandby ? (
            <Button variant="outline" onClick={() => setStandbyOpen(true)}>
              <House className="h-4 w-4" /> Stand by
            </Button>
          ) : null}
          {canEditDaysOff ? (
            <Button variant="outline" onClick={() => setDaysOffOpen(true)}>
              <CalendarOff className="h-4 w-4" /> วันหยุด/วันลา
            </Button>
          ) : null}
        </PageHeader>
      )}

      <div className="mb-4 rounded-lg border border-border bg-card p-4 shadow-sm">
        {/* On a phone the heading is the switch that opens the panel, and says
            what is filtered while it is shut. Two elements rather than one
            that changes its nature: from sm up there is nothing to open, so
            there is no button there to focus or to announce as collapsed. */}
        <button
          type="button"
          aria-expanded={filtersOpen}
          aria-controls="tech-cal-filters"
          onClick={() => setFiltersOpen((v) => !v)}
          className="-mx-2 -my-3 flex min-h-11 w-[calc(100%+1rem)] items-center gap-2 rounded-md px-2 text-left text-sm font-medium transition-colors hover:bg-muted/40 active:bg-muted/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:hidden"
        >
          <Filter className="h-4 w-4 shrink-0 text-primary" />
          <span className="shrink-0">ตัวกรอง</span>
          <span className="line-clamp-2 min-w-0 flex-1 break-words text-xs font-normal text-muted-foreground">
            {filterSummary}
          </span>
          <ChevronDown
            className={cn(
              "h-4 w-4 shrink-0 text-muted-foreground transition-transform",
              filtersOpen && "rotate-180"
            )}
          />
        </button>
        <div className="hidden items-center gap-2 text-sm font-semibold sm:flex">
          <Filter className="h-4 w-4 text-primary" /> ตัวกรอง
        </div>
        <div
          id="tech-cal-filters"
          className={cn("mt-5 sm:mt-3", filtersOpen ? "block" : "hidden", "sm:block")}
        >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {self ? null : (
          <>
          <label className="min-w-0 text-xs text-muted-foreground">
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
          <div className="min-w-0 text-xs text-muted-foreground">
            ช่าง
            {/* Dressed as the fields either side of it: same height, same
                outline, and the same text size under a thumb. */}
            <button
              type="button"
              onClick={() => setPickerOpen(true)}
              aria-haspopup="dialog"
              aria-label={`ช่าง: ${pickerSummary}`}
              className="mt-1 flex h-(--control-h) w-full min-w-0 items-center gap-2 rounded-md border border-input bg-card px-3 text-left text-sm text-foreground shadow-sm transition-colors hover:bg-muted/40 active:bg-muted/70 focus-visible:border-ring focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:text-base"
            >
              <UsersRound className="h-4 w-4 shrink-0 text-muted-foreground" />
              <span className="min-w-0 flex-1 truncate">{pickerSummary}</span>
              {ticked.length ? (
                <span className="shrink-0 rounded-full bg-primary px-1.5 text-[11px] font-medium tabular-nums text-primary-foreground">
                  {ticked.length}
                </span>
              ) : null}
              <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" />
            </button>
          </div>
          </>
          )}
          <label className="min-w-0 text-xs text-muted-foreground">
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
          <div className="min-w-0 text-xs text-muted-foreground">
            <span id="tech-cal-show">แสดง</span>
            {/* Wrapped, not one swiping line: these are switches, each on or
                off by itself, and one off the edge is one nobody knows is off. */}
            <div role="group" aria-labelledby="tech-cal-show" className="mt-1 flex flex-wrap gap-1.5">
              <Toggle on={showJobs} onClick={() => setShowJobs((v) => !v)}>
                <Wrench className="h-3.5 w-3.5" /> ใบงาน
              </Toggle>
              <Toggle on={showActivities} onClick={() => setShowActivities((v) => !v)}>
                <GraduationCap className="h-3.5 w-3.5" /> ประชุม/อบรม/สอบ
              </Toggle>
              <Toggle on={showDuty} onClick={() => setShowDuty((v) => !v)}>
                <Construction className="h-3.5 w-3.5" /> Site-Duty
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
                <CalendarOff className="h-3.5 w-3.5" /> วันหยุด/ลา
              </Toggle>
              <Toggle on={showStandby} onClick={() => setShowStandby((v) => !v)}>
                <House className="h-3.5 w-3.5" /> Stand by
              </Toggle>
            </div>
          </div>
        </div>

        {/* Who is on the calendar right now, each one a tap away from removal. */}
        {ticked.length && !self ? (
          <div className="mt-3 flex flex-wrap items-center gap-1 border-t border-border pt-3 pointer-coarse:gap-1.5">
            {ticked.map((id) => {
              const t = techById.get(id);
              if (!t) return null;
              return (
                <span
                  key={id}
                  className="inline-flex min-h-6 max-w-full items-center gap-0.5 rounded-full pl-3 pr-0.5 text-xs font-medium pointer-coarse:min-h-9 pointer-coarse:text-sm"
                  style={{ backgroundColor: techColor(t), color: textOn(techColor(t)) }}
                >
                  <span className="min-w-0 truncate">{shortName(t)}</span>
                  {/* As big as the row of chips allows under a thumb: a full
                      44px each would make the chips bulkier than the names.
                      The rest of the target is an unseen margin round it. */}
                  <button
                    type="button"
                    onClick={() => toggle(id)}
                    aria-label={`เอา ${t.name} ออกจากตัวกรอง`}
                    className="relative inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full transition-colors hover:bg-black/15 active:bg-black/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-current pointer-coarse:h-9 pointer-coarse:w-9 pointer-coarse:after:absolute pointer-coarse:after:-inset-1"
                  >
                    <X className="h-3 w-3 pointer-coarse:h-4 pointer-coarse:w-4" />
                  </button>
                </span>
              );
            })}
            <button
              type="button"
              onClick={() => setPicked([])}
              className="relative ml-1 inline-flex items-center rounded px-1 py-1 text-xs text-muted-foreground underline-offset-2 transition-colors hover:underline active:bg-muted/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:ml-2 pointer-coarse:min-h-9 pointer-coarse:px-2 pointer-coarse:text-sm pointer-coarse:after:absolute pointer-coarse:after:inset-x-0 pointer-coarse:after:-inset-y-1"
            >
              ล้างทั้งหมด
            </button>
          </div>
        ) : null}
        </div>
      </div>

      {self ? null : (
        <div role="group" aria-label="มุมมอง" className="mb-3 flex gap-1.5">
          <Toggle on={!cards} onClick={() => setLayout("calendar")}>
            <CalendarDays className="h-3.5 w-3.5" /> ปฏิทินรวม
          </Toggle>
          <Toggle on={cards} onClick={() => setLayout("cards")}>
            <LayoutGrid className="h-3.5 w-3.5" /> การ์ดรายคน
          </Toggle>
        </div>
      )}

      {shown.size === 0 ? (
        <div className="rounded-lg border border-dashed border-border py-10 text-center text-sm text-muted-foreground">
          <CalendarDays className="mx-auto mb-2 h-6 w-6" />
          ไม่มีช่างตามตัวกรองนี้
        </div>
      ) : cards ? (
        <TechCards
          people={rowsPeople}
          entries={visible}
          daysOff={shownDaysOff}
          standby={shownStandby}
          offDays={offDays}
          teamName={teamName}
        />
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
              standby={shownStandby}
              self={self}
            />
          )}
        />
      )}

      {standbyOpen ? (
        <StandbyDialog onClose={() => setStandbyOpen(false)} standby={standby} technicians={technicians} />
      ) : null}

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
      [t.name, t.nickname, teamNames(t, teamName) || "ยังไม่มีทีม"]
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
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs">
          <span className="text-muted-foreground">
            พบ {matches.length} คน · เลือกแล้ว {ticked.length} คน
          </span>
          {/* One ticks everyone and the other unticks everyone, so each gets
              a target of its own with air between them: a miss here undoes
              the whole selection. */}
          <div className="-mx-1 flex shrink-0 gap-1 pointer-coarse:gap-3">
            <button
              type="button"
              onClick={tickMatches}
              disabled={!matches.length}
              className="-my-2 rounded px-1 py-2 font-medium text-primary transition-colors hover:underline active:bg-muted/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 pointer-coarse:-my-1 pointer-coarse:px-2 pointer-coarse:py-3 pointer-coarse:text-sm"
            >
              {allMatchesTicked ? "ยกเลิกที่ค้นเจอ" : "เลือกทั้งหมดที่ค้นเจอ"}
            </button>
            <button
              type="button"
              onClick={() => onChange([])}
              disabled={!ticked.length}
              className="-my-2 rounded px-1 py-2 text-muted-foreground transition-colors hover:underline active:bg-muted/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 pointer-coarse:-my-1 pointer-coarse:px-2 pointer-coarse:py-3 pointer-coarse:text-sm"
            >
              ล้าง
            </button>
          </div>
        </div>
        {/* Capped, so the dialog and its เสร็จ button fit a phone's screen
            with the list scrolling inside it. */}
        <ul className="max-h-[min(55dvh,24rem)] divide-y divide-border overflow-y-auto overscroll-contain rounded-md border border-border">
          {matches.length === 0 ? (
            <li className="px-3 py-6 text-center text-sm text-muted-foreground">ไม่พบช่างที่ค้นหา</li>
          ) : (
            matches.map((t) => {
              const on = set.has(t.id);
              return (
                <li key={t.id}>
                  <label className="flex min-h-(--control-h) cursor-pointer items-center gap-3 px-3 py-2 hover:bg-muted/40 active:bg-muted/70">
                    <input
                      type="checkbox"
                      checked={on}
                      onChange={() => toggle(t.id)}
                      className="h-4 w-4 shrink-0 accent-primary pointer-coarse:h-5 pointer-coarse:w-5"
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
                      {teamNames(t, teamName) || "ยังไม่มีทีม"}
                    </span>
                  </label>
                </li>
              );
            })
          )}
        </ul>
        <ModalFooter>
          <Button type="button" onClick={onClose}>
            <Check className="h-4 w-4" /> เสร็จ
          </Button>
        </ModalFooter>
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
  const days = entryDays(e);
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

/** A day-view bar: a link to its job, or the same box when it has no page. */
function BarBox({
  href,
  ...props
}: {
  href: string | null;
  title: string;
  className: string;
  style?: React.CSSProperties;
  children: React.ReactNode;
}) {
  return href ? <Link href={href} {...props} /> : <div {...props} />;
}

/** The least a bar on the timeline is drawn, whatever its minutes come to. */
const BAR_MIN_PX = 72;
/**
 * The narrowest the timeline's track gets: the 40rem strip less the 7rem name
 * column. Only what the lanes are worked out from until the real width has
 * been measured — the narrowest track is the one where bars crowd most.
 */
const TRACK_MIN_PX = 528;

/**
 * Said beside a person's name in the day view, where the eye lands when
 * looking for someone to send: on leave, standing by, off for the holiday, or
 * free. Standing by holds on a holiday: that is what it is for.
 */
function DayStatus({
  leave,
  standby,
  free,
  holiday,
}: {
  leave: DayOff[];
  standby: Standby[];
  free: boolean;
  holiday: boolean;
}) {
  if (leave.length) {
    return (
      <Badge tone="warning" className="shrink-0 px-1.5" title={leave.map((l) => l.title || "ลา").join(", ")}>
        ลา
      </Badge>
    );
  }
  if (!free) return null;
  if (standby.length) {
    return (
      <Badge tone="teal" className="shrink-0 px-1.5" title={standby.map((s) => standbyLabel(s.note)).join(", ")}>
        Stand by
      </Badge>
    );
  }
  return holiday ? (
    <Badge tone="danger" className="shrink-0 px-1.5">
      หยุด
    </Badge>
  ) : (
    <Badge tone="success" className="shrink-0 px-1.5">
      ว่าง
    </Badge>
  );
}

/**
 * One day, one row per technician — everyone the filters show, booked or not,
 * so the free ones are as plain to see as the busy ones.
 *
 * Where there is room it is a timeline: each booking a bar in that person's
 * colour, placed by its time; two at once stack. A phone has no room for
 * twelve hours side by side, so there the same rows are a list — each person,
 * then their bookings with the times written out. Which of the two shows goes
 * by the width of the calendar itself, not of the screen.
 *
 * With `self` (ปฏิทินของฉัน) there is one person and they know who they are:
 * no name column, no head-count.
 */
function DayView({
  date,
  people,
  entries,
  teamName,
  daysOff,
  standby,
  self,
}: {
  date: string;
  people: Tech[];
  entries: (CalEntry & { on: Tech[] })[];
  teamName: Map<string, string>;
  daysOff: DayOff[];
  standby: Standby[];
  self: boolean;
}) {
  const covering = daysOff.filter((d) => d.start <= date && date <= d.end);
  const holidays = covering.filter((d) => !d.technicianId);
  const leaveOf = (id: string) => covering.filter((d) => d.technicianId === id);
  // Leave put in afterwards wins: they are not ready to go after all.
  const standbyOf = (id: string) =>
    leaveOf(id).length ? [] : standby.filter((s) => s.technicianId === id && s.start <= date && date <= s.end);

  // The track is the part of the timeline the hours are spread across. Its
  // width is what turns a bar's minimum width into minutes (below). Zero means
  // the timeline is not the one showing; the last real width is kept.
  const trackRef = useRef<HTMLDivElement>(null);
  const [trackPx, setTrackPx] = useState(TRACK_MIN_PX);
  useEffect(() => {
    const el = trackRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => {
      const w = Math.round(entry.contentRect.width);
      if (w > 0) setTrackPx(w);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const { rows, startH, endH } = useMemo(() => {
    const today = entries.filter((e) => entryDays(e).includes(date));
    const booked = people.map((p) => ({
      person: p,
      bars: today
        .filter((e) => e.on.some((t) => t.id === p.id))
        .map((e) => barFor(e, date))
        .sort((a, b) => a.from - b.from || b.to - a.to),
    }));

    // The hours drawn: 07–19, widened to take in every real time on the day.
    const all = booked.flatMap((r) => r.bars);
    const lo = Math.min(7 * 60, ...all.filter((b) => b.timedFrom).map((b) => b.from));
    const hi = Math.max(19 * 60, ...all.filter((b) => b.timedTo).map((b) => b.to));
    const startH = Math.max(0, Math.floor(lo / 60));
    const endH = Math.min(24, Math.ceil(hi / 60));

    // A bar is never drawn narrower than BAR_MIN_PX, so a short job covers
    // more of its lane than its minutes say. It holds the lane for that long:
    // the job after it goes to the next lane instead of being painted over.
    const hold = Math.ceil(((endH - startH) * 60 * BAR_MIN_PX) / trackPx);
    const rows = booked.map(({ person, bars }) => {
      // Lanes: each bar takes the first lane free by where it starts on screen
      // (a booking that began on an earlier day starts at the left edge, and
      // a short one at the end of the day is drawn pulled back from the right
      // edge, far enough to fit its minimum width).
      const ends: number[] = [];
      const laid: Bar[] = bars.map((b) => {
        const left = Math.min(Math.max(b.from, startH * 60), endH * 60 - hold);
        let lane = ends.findIndex((end) => end <= left);
        if (lane === -1) lane = ends.length;
        ends[lane] = Math.max(b.to, left + hold);
        return { ...b, lane };
      });
      return { person, bars: laid, lanes: Math.max(1, ends.length) };
    });
    return { rows, startH, endH };
  }, [entries, people, date, trackPx]);

  const span = (endH - startH) * 60;
  const pct = (min: number) =>
    (Math.min(Math.max(min - startH * 60, 0), span) / span) * 100;
  const hours = Array.from({ length: endH - startH + 1 }, (_, i) => startH + i);

  const busy = rows.filter((r) => r.bars.length).length;
  const onLeave = rows.filter((r) => !r.bars.length && leaveOf(r.person.id).length).length;
  const onStandby = rows.filter((r) => !r.bars.length && standbyOf(r.person.id).length).length;
  // On a holiday, nobody without work is "free" — they are off.
  const freeWord = holidays.length ? "หยุด" : "ว่าง";
  const now = new Date();
  const isToday = date === format(now, "yyyy-MM-dd");
  const nowMin = now.getHours() * 60 + now.getMinutes();

  // Seven rem of names beside the track until the calendar is wide enough for
  // the full name and team as well.
  const cols = self
    ? "grid-cols-1"
    : "grid-cols-[7rem_minmax(0,1fr)] @4xl:grid-cols-[210px_minmax(0,1fr)]";
  /** Full name and team — the second line by a nickname. Null when there is neither. */
  const subLine = (p: Tech) => {
    const line = [teamNames(p, teamName), p.active ? undefined : "พักงาน"]
      .filter(Boolean)
      .join(" · ");
    return p.nickname || line ? (
      <>
        {p.nickname ? <div className="truncate">{p.name}</div> : null}
        {/* The team, when there is one; no line for "no team". */}
        {line ? <div className="truncate">{line}</div> : null}
      </>
    ) : null;
  };

  return (
    // The container the two layouts below choose between. Nothing in here
    // covers the screen, so making it one traps nothing.
    <div className="@container">
      {holidays.length ? (
        <div className="mb-2 flex items-center gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">
          <CalendarOff className="h-4 w-4 shrink-0" />
          <span className="min-w-0 break-words">
            วันหยุด: {holidays.map((h) => h.title || "วันหยุด").join(", ")}
          </span>
        </div>
      ) : null}
      {self ? null : (
        <div className="mb-2 text-xs text-muted-foreground">
          มีงาน {busy} คน{onLeave ? ` · ลา ${onLeave} คน` : ""}
          {onStandby ? ` · Stand by ${onStandby} คน` : ""} · {freeWord} {rows.length - busy - onLeave - onStandby} คน
        </div>
      )}

      {/* The list: a narrow calendar (a phone, mostly). */}
      <ul className="divide-y divide-border border-t border-border @2xl:hidden">
        {rows.map(({ person: p, bars }) => {
          const color = techColor(p);
          const leave = leaveOf(p.id);
          const ready = standbyOf(p.id);
          const sub = subLine(p);
          return (
            <li key={p.id} className="py-2.5">
              {self ? null : (
                <div className="flex min-w-0 items-center gap-2">
                  <span
                    className="min-w-0 truncate rounded-full px-2 py-0.5 text-xs font-semibold"
                    style={{ backgroundColor: color, color: textOn(color) }}
                  >
                    {shortName(p)}
                  </span>
                  <DayStatus leave={leave} standby={ready} free={bars.length === 0} holiday={holidays.length > 0} />
                  {sub ? (
                    <div className="min-w-0 flex-1 text-xs leading-tight text-muted-foreground">{sub}</div>
                  ) : null}
                </div>
              )}
              {leave.length ? (
                <div
                  className={cn(
                    "break-words rounded-md bg-amber-100/70 px-3 py-1.5 text-xs text-amber-800 dark:bg-amber-950/40 dark:text-amber-300",
                    !self && "mt-2"
                  )}
                >
                  ลา · {leave.map((l) => l.title || "ลา").join(", ")}
                </div>
              ) : null}
              {ready.length ? (
                <div
                  className={cn(
                    "break-words rounded-md bg-teal-100/70 text-teal-800 dark:bg-teal-950/40 dark:text-teal-300 px-3 py-1.5 text-xs",
                    !self && "mt-2"
                  )}
                >
                  {ready.map((s) => standbyLabel(s.note)).join(", ")}
                </div>
              ) : null}
              {bars.length ? (
                <ul className={cn("space-y-1.5", (!self || leave.length > 0 || ready.length > 0) && "mt-2")}>
                  {bars.map((b) => (
                    <li key={b.key}>
                      <BarBox
                        href={b.href}
                        title={`${b.time} · ${b.label} — ${b.status}`}
                        className={cn(
                          "flex min-h-11 items-center gap-3 rounded-md border border-l-4 border-border px-3 py-2",
                          b.href &&
                            "hover:bg-muted/40 active:bg-muted/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                          b.closed && "opacity-60"
                        )}
                        // The person's colour, as the stripe the bar would be.
                        style={{ borderLeftColor: color }}
                      >
                        <span className="w-[5.25rem] shrink-0 whitespace-nowrap text-xs font-semibold tabular-nums">
                          {b.time}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block break-words text-sm font-medium">{b.label}</span>
                          <span className="block text-xs text-muted-foreground">{b.status}</span>
                        </span>
                        {b.href ? (
                          <ChevronRight aria-hidden className="h-4 w-4 shrink-0 text-muted-foreground" />
                        ) : null}
                      </BarBox>
                    </li>
                  ))}
                </ul>
              ) : self && !leave.length && !ready.length ? (
                <p className="py-2 text-center text-sm text-muted-foreground">
                  {holidays.length ? "วันหยุด — ไม่มีงาน" : "ไม่มีงานในวันนี้"}
                </p>
              ) : null}
            </li>
          );
        })}
      </ul>

      {/* The timeline. `isolate` keeps the pinned names' z-index to this box:
          without it they would be drawn over the app's sticky top bar. The
          lane is a full target's height under a thumb. */}
      <div className="isolate hidden overflow-x-auto overscroll-x-contain [--lane:36px] @2xl:block pointer-coarse:[--lane:44px]">
        <div className="min-w-[40rem]">
          <div className={cn("grid border-b border-border", cols)}>
            {self ? null : (
              <div className="sticky left-0 z-20 bg-card py-1 text-xs text-muted-foreground">
                ช่าง ({rows.length})
              </div>
            )}
            <div ref={trackRef} className="relative h-6">
              {hours.map((h) => (
                <span
                  key={h}
                  className="absolute top-1 -translate-x-1/2 text-[11px] tabular-nums text-muted-foreground first:translate-x-0 last:-translate-x-full"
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
            const ready = standbyOf(p.id);
            return (
              <div key={p.id} className={cn("grid border-b border-border last:border-b-0", cols)}>
                {self ? null : (
                  // Pinned while the track scrolls under it, so a bar can
                  // always be traced back to whose row it is on. Opaque, and
                  // above the bars and the now-line, for the same reason.
                  <div className="sticky left-0 z-20 flex min-w-0 items-center gap-1.5 bg-card py-1.5 pr-2 @4xl:gap-2">
                    <span
                      className="min-w-0 truncate rounded-full px-2 py-0.5 text-xs font-semibold @4xl:shrink-0"
                      style={{ backgroundColor: color, color: textOn(color) }}
                      title={p.nickname ? `${p.name} (${p.nickname})` : p.name}
                    >
                      {shortName(p)}
                    </span>
                    <DayStatus leave={leave} standby={ready} free={bars.length === 0} holiday={holidays.length > 0} />
                    {/* Dropped with the narrow name column: there is no room
                        for it there, and the nickname's tooltip has the name. */}
                    <div className="hidden min-w-0 text-[11px] leading-tight text-muted-foreground @4xl:block">
                      {subLine(p)}
                    </div>
                  </div>
                )}
                <div className="relative" style={{ height: `calc(${lanes} * var(--lane) + 8px)` }}>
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
                      <span className="truncate">ลา · {leave.map((l) => l.title || "ลา").join(", ")}</span>
                    </div>
                  ) : null}
                  {ready.length ? (
                    <div className="absolute inset-0 flex items-center bg-teal-100/70 text-teal-800 dark:bg-teal-950/40 dark:text-teal-300 px-2 text-xs">
                      <span className="truncate">{ready.map((s) => standbyLabel(s.note)).join(", ")}</span>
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
                        "absolute flex flex-col justify-center overflow-hidden rounded px-1.5 py-0.5 text-[11px] leading-tight shadow-sm hover:ring-2 hover:ring-foreground/40 active:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground/70",
                        b.closed && "opacity-60"
                      )}
                      style={{
                        top: `calc(4px + ${b.lane} * var(--lane))`,
                        height: "calc(var(--lane) - 4px)",
                        // Never past the right edge: a short job late in
                        // the day would stick out of the track by its
                        // minimum width and set the whole strip scrolling.
                        left: `min(${pct(b.from)}%, calc(100% - ${BAR_MIN_PX}px))`,
                        width: `max(${pct(b.to) - pct(b.from)}%, ${BAR_MIN_PX}px)`,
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
              // The size of the small button beside it, under a mouse and a thumb.
              className="inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-md border border-border px-3 text-sm font-medium transition-colors hover:bg-muted active:bg-border/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background pointer-coarse:h-10"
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
            {/* The filled button is the next step: choosing a file, then, once
                its rows are listed below, saving them. */}
            <Button
              type="button"
              size="sm"
              variant={preview ? "outline" : "primary"}
              onClick={() => fileRef.current?.click()}
              disabled={pending}
            >
              <Upload className="h-4 w-4" /> เลือกไฟล์…
            </Button>
            {fileName ? (
              <span className="min-w-0 truncate text-xs text-muted-foreground">{fileName}</span>
            ) : null}
            {pending ? (
              <span className="whitespace-nowrap text-xs text-muted-foreground">กำลังทำงาน…</span>
            ) : null}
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
                {bad ? (
                  <span className="font-medium text-red-600 dark:text-red-400">ผิด {bad} (จะไม่ถูกบันทึก)</span>
                ) : null}
              </div>
              {/* Five columns do not fit a phone: the table keeps a width it
                  can be read at and this box scrolls both ways. */}
              <div className="max-h-72 overflow-auto overscroll-contain rounded-md border border-border">
                <table className="w-full min-w-[32rem] text-xs">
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
                            <span className="text-red-600 dark:text-red-400">{r.error}</span>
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
                className="-my-2 -mr-1 shrink-0 rounded px-1 py-2 text-xs text-muted-foreground underline-offset-2 transition-colors hover:underline active:bg-muted/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:py-3 pointer-coarse:text-sm"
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
            <ul className="max-h-72 divide-y divide-border overflow-auto overscroll-contain rounded-md border border-border">
              {listed.map((d) => {
                const who = d.technicianId ? techById.get(d.technicianId) : null;
                return (
                  <li key={d.id} className="flex items-center gap-2 py-2 pl-3 pr-1.5 text-sm sm:gap-3">
                    <Badge tone={d.technicianId ? "warning" : "danger"} className="shrink-0">
                      {d.technicianId ? "ลา" : "วันหยุด"}
                    </Badge>
                    <div className="min-w-0 flex-1">
                      <div className="truncate">{d.title || (d.technicianId ? "ลา" : "วันหยุด")}</div>
                      <div className="text-xs text-muted-foreground">{fmtRange(d.start, d.end)}</div>
                    </div>
                    {who ? (
                      <span
                        className="max-w-[35%] shrink-0 truncate rounded-full px-2 py-0.5 text-xs font-semibold"
                        style={{ backgroundColor: techColor(who), color: textOn(techColor(who)) }}
                      >
                        {shortName(who)}
                      </span>
                    ) : d.technicianId ? null : (
                      <span className="shrink-0 whitespace-nowrap text-xs text-muted-foreground">ทุกคน</span>
                    )}
                    <button
                      type="button"
                      onClick={() => remove(d)}
                      disabled={pending}
                      aria-label={`ลบ ${d.title || (d.technicianId ? "ลา" : "วันหยุด")} ${fmtRange(d.start, d.end)}`}
                      title="ลบ"
                      className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-muted hover:text-destructive active:bg-border/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 pointer-coarse:h-11 pointer-coarse:w-11"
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

/**
 * One of the "แสดง" switches. Most of them are on at once, so an on one is
 * tinted rather than filled: five filled pills in a row would outshout the
 * calendar they sit above.
 */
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
    <Chip
      active={on}
      onClick={onClick}
      className={on ? "bg-accent text-accent-foreground" : undefined}
    >
      {children}
    </Chip>
  );
}
