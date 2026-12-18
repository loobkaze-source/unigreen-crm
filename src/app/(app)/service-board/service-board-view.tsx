"use client";

import { useMemo, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import {
  CalendarClock,
  CalendarDays,
  Check,
  ClipboardList,
  LifeBuoy,
  List,
  Repeat,
  Search,
  Wrench,
} from "lucide-react";
import { PageHeader } from "@/components/app/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Chip, ChipRow } from "@/components/ui/chip";
import { Input } from "@/components/ui/input";
import { EmptyState } from "@/components/ui/empty-state";
import { LinkPendingLabel } from "@/components/ui/link-pending";
import { cn } from "@/lib/utils";
import { bangkokDay, fmtDate } from "@/lib/format";
import {
  WO_JOB_CLASS,
  WO_STATUSES,
  statusMeta,
  woCode,
  jobClassLabel,
  billingMeta,
  typeLabel,
} from "../work-orders/constants";
import { CASE_STATUS, caseStatusMeta } from "../cases/constants";
import type { CaseStatus, SlaPriority } from "@/lib/database.types";
import { slaMeta, slaState } from "@/lib/sla";
import { useNow } from "@/lib/use-now";
import { MonthCalendar, type CalendarItem } from "@/components/app/month-calendar";
import {
  CARDS,
  parseBoardUi,
  readBoardUiCookie,
  saveBoardUi,
  subscribeBoardUi,
  type BoardUi,
  type CardKey,
} from "./ui-state";

type Board = { value: string; label: string };
type CaseRow = {
  id: string;
  code: string | null;
  number: number | null;
  subject: string;
  status: string;
  dept_code: string | null;
  case_type: string | null;
  case_date: string | null;
  employee: string | null;
  site: string | null;
  sla_priority: SlaPriority | null;
  sla_due_at: string | null;
  /** When the SLA clock stopped (see slaStop): first start for Shell, the fix for EV. */
  responded_at: string | null;
};
const caseCode = (c: CaseRow) =>
  c.code ?? (c.number ? `CASE-${String(c.number).padStart(4, "0")}` : "เคส");
type WO = {
  id: string;
  number: number | null;
  report_no: string | null;
  title: string;
  status: string;
  board_key: string | null;
  scheduled_start: string | null;
  job_class: string | null;
  billing: string | null;
  technician_id: string | null;
  site: string | null;
};
type Contract = {
  id: string;
  title: string;
  board_key: string | null;
  site_id: string | null;
  site: string | null;
};
/** "Solar PM 5Y · PTT Station …" — the title says what, the site says where. */
const contractLabel = (c?: Contract) =>
  c ? [c.title, c.site].filter(Boolean).join(" · ") : "สัญญาบริการ";
type Visit = { id: string; contract_id: string; seq: number; due_date: string };
type Tech = { id: string; name: string; nickname: string | null };

/**
 * How much of each list is shown at once.
 *
 * A board can carry hundreds of rounds — every one of them a row with a link
 * in it — and nobody scrolls to the four-hundredth. Twenty is a screenful;
 * a hundred is as far as this page is worth taking, and past that the
 * contracts and work-order pages are the ones with the filters.
 */
const PAGE = 20;
const MAX = 100;

const isOverdue = (d: string) => {
  const dt = new Date(d + (d.length <= 10 ? "T00:00:00" : ""));
  return !Number.isNaN(dt.getTime()) && dt.getTime() < Date.now();
};

/**
 * The calendar draws what falls on a day: a round's due date, a job's
 * appointment. A case has neither — it is open until it is closed — so it
 * stays on the list and its switch is not offered over the calendar.
 */
const onCalendar = (k: CardKey) => k !== "cases";

/**
 * A row of a board list. The whole row is the link, not just its title: a
 * thumb gets the full box, and the row answers a hover, a press and the
 * keyboard the same way in all three lists.
 */
const ROW =
  "group block rounded-md border border-border px-3 py-2 transition-colors hover:bg-muted/50 active:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
/** A row's title: up to two lines, and it pulses while its page is loading. */
const ROW_TITLE = "line-clamp-2 break-words text-sm font-medium group-hover:text-primary";
/** Code and badges: whole pills move to the next line, none is squeezed. */
const ROW_BADGES = "flex flex-wrap items-center gap-x-2 gap-y-1";

export function ServiceBoardView({
  uiCookie,
  boards,
  cases,
  workOrders,
  contracts,
  visits,
  technicians,
}: {
  /** How the board was last left (raw cookie), so the first paint matches. */
  uiCookie: string;
  boards: Board[];
  /** Open and in-progress cases on the boards this user can see. */
  cases: CaseRow[];
  workOrders: WO[];
  contracts: Contract[];
  visits: Visit[];
  technicians: Tech[];
}) {
  // The cookie is the state: the server's copy paints the first frame, the
  // browser's own copy is read from then on, and every change writes it.
  const raw = useSyncExternalStore(subscribeBoardUi, readBoardUiCookie, () => uiCookie);
  const ui = useMemo(() => parseBoardUi(raw), [raw]);
  // A saved tab for a board this user has since lost falls back to the first.
  const active = boards.some((b) => b.value === ui.tab)
    ? (ui.tab as string)
    : (boards[0]?.value ?? "");
  const asCalendar = ui.calendar;
  const hidden = ui.hidden;
  const shows = (k: CardKey) => !hidden.includes(k);

  const remember = (next: Partial<BoardUi>) =>
    saveBoardUi({ tab: active, calendar: asCalendar, hidden, ...next });
  const setActive = (tab: string) => remember({ tab });
  const setAsCalendar = (calendar: boolean) => remember({ calendar });
  const toggleCard = (k: CardKey) =>
    remember({ hidden: hidden.includes(k) ? hidden.filter((x) => x !== k) : [...hidden, k] });
  const visibleCount = CARDS.filter((c) => shows(c.key)).length;
  const calendarCount = CARDS.filter((c) => onCalendar(c.key) && shows(c.key)).length;
  const [visitLimit, setVisitLimit] = useState(PAGE);
  const [woLimit, setWoLimit] = useState(PAGE);
  const [caseLimit, setCaseLimit] = useState(PAGE);
  // Filters on the open-cases card: a status (or "เลยกำหนด", the cases past
  // their SLA), a case type, and words to find. Not remembered: a board opened
  // tomorrow should show every open case again.
  const [caseShow, setCaseShow] = useState<string>("all");
  const [caseType, setCaseType] = useState<string>("all");
  const [caseQuery, setCaseQuery] = useState("");
  // The same for the open-jobs card: a status, CM or PM, and words to find.
  const [woShow, setWoShow] = useState<string>("all");
  const [woClass, setWoClass] = useState<string>("all");
  const [woQuery, setWoQuery] = useState("");
  const now = useNow();
  // Switching department starts both lists over — carrying a "showing 100"
  // into a board with six rows on it just looks broken.
  const [shownFor, setShownFor] = useState(active);
  if (shownFor !== active) {
    setShownFor(active);
    setVisitLimit(PAGE);
    setWoLimit(PAGE);
    setCaseLimit(PAGE);
    setCaseShow("all");
    setCaseType("all");
    setCaseQuery("");
    setWoShow("all");
    setWoClass("all");
    setWoQuery("");
  }

  const contractMap = useMemo(
    () => new Map(contracts.map((c) => [c.id, c])),
    [contracts]
  );
  const techName = useMemo(() => {
    const m = new Map(technicians.map((t) => [t.id, t.nickname || t.name]));
    return (id: string | null) => (id ? m.get(id) : undefined);
  }, [technicians]);

  const boardVisits = useMemo(
    () =>
      visits.filter((v) => contractMap.get(v.contract_id)?.board_key === active),
    [visits, contractMap, active]
  );
  const boardCases = useMemo(
    () => {
      // Cases whose SLA clock is still running come first (a Shell case until
      // work starts, an EV case until it is fixed), nearest deadline at the
      // top; the rest keep the newest-first order they arrived in.
      const waiting = (c: CaseRow) => (c.sla_due_at && !c.responded_at ? Date.parse(c.sla_due_at) : null);
      return cases
        .filter((c) => c.dept_code === active)
        .map((c, i) => ({ c, i, w: waiting(c) }))
        .sort((a, b) =>
          a.w !== null && b.w !== null ? a.w - b.w : a.w !== null ? -1 : b.w !== null ? 1 : a.i - b.i
        )
        .map((x) => x.c);
    },
    [cases, active]
  );
  const caseOverdue = (c: CaseRow) =>
    now !== null && slaState(c, c.responded_at, now)?.key === "overdue";
  // Each filter's chips count what the other filters leave, so a chip never
  // promises rows that picking it would not show.
  const caseByType = boardCases.filter((c) => caseType === "all" || c.case_type === caseType);
  const caseByShow = boardCases.filter((c) =>
    caseShow === "all" ? true : caseShow === "overdue" ? caseOverdue(c) : c.status === caseShow
  );
  const caseWords = caseQuery.trim().toLowerCase();
  const caseFound = (c: CaseRow) =>
    !caseWords ||
    [caseCode(c), c.subject, c.site, c.employee]
      .filter(Boolean)
      .join(" ")
      .toLowerCase()
      .includes(caseWords);
  const shownCases = caseByShow.filter(
    (c) => (caseType === "all" || c.case_type === caseType) && caseFound(c)
  );
  const caseStatuses = CASE_STATUS.filter((s) => boardCases.some((c) => c.status === s.value));
  const caseTypes = [...new Set(boardCases.map((c) => c.case_type).filter(Boolean) as string[])];
  const pickCases = (f: () => void) => {
    f();
    setCaseLimit(PAGE);
  };
  const boardWOs = useMemo(
    () => workOrders.filter((w) => w.board_key === active),
    [workOrders, active]
  );
  const woByClass = boardWOs.filter((w) => woClass === "all" || w.job_class === woClass);
  const woByShow = boardWOs.filter((w) => woShow === "all" || w.status === woShow);
  const woWords = woQuery.trim().toLowerCase();
  const woFound = (w: WO) => {
    if (!woWords) return true;
    const tech = technicians.find((t) => t.id === w.technician_id);
    return [woCode(w), w.title, w.site, tech?.name, tech?.nickname]
      .filter(Boolean)
      .join(" ")
      .toLowerCase()
      .includes(woWords);
  };
  const shownWOs = woByShow.filter(
    (w) => (woClass === "all" || w.job_class === woClass) && woFound(w)
  );
  const woStatuses = WO_STATUSES.filter((s) => boardWOs.some((w) => w.status === s.value));
  const woClasses = WO_JOB_CLASS.filter((j) => boardWOs.some((w) => w.job_class === j.value));
  const pickWOs = (f: () => void) => {
    f();
    setWoLimit(PAGE);
  };

  /**
   * Both lists as one, keyed by the day they fall on. A round and a job are
   * different records with different pages behind them, but on a calendar they
   * are the same thing: something that has to happen on a date.
   */
  const calendarItems = useMemo<CalendarItem[]>(() => {
    const rounds = (hidden.includes("visits") ? [] : boardVisits).map((v) => ({
      id: `v-${v.id}`,
      date: v.due_date.slice(0, 10),
      href: `/service-contracts/${v.contract_id}`,
      label: `รอบที่ ${v.seq} · ${contractLabel(contractMap.get(v.contract_id))}`,
      sub: isOverdue(v.due_date) ? "เลยกำหนด" : "รอบบริการตามสัญญา",
      tone: (isOverdue(v.due_date) ? "danger" : "info") as CalendarItem["tone"],
    }));
    const jobs = (hidden.includes("workOrders") ? [] : boardWOs)
      // A job nobody has scheduled has no day to be drawn on; it stays on the
      // list, where "ยังไม่นัดหมาย" is a thing you can act on.
      .filter((w) => w.scheduled_start)
      .map((w) => ({
        id: `w-${w.id}`,
        date: bangkokDay(w.scheduled_start),
        href: `/work-orders/${w.id}`,
        label: `${woCode(w)} · ${w.title}`,
        sub: [statusMeta(w.status as never).label, techName(w.technician_id)]
          .filter(Boolean)
          .join(" · "),
        tone: statusMeta(w.status as never).tone as CalendarItem["tone"],
      }));
    return [...rounds, ...jobs].sort((a, b) => a.date.localeCompare(b.date));
  }, [boardVisits, boardWOs, contractMap, techName, hidden]);

  const countFor = (key: string) => {
    const v = visits.filter((x) => contractMap.get(x.contract_id)?.board_key === key).length;
    const w = workOrders.filter((x) => x.board_key === key).length;
    const c = cases.filter((x) => x.dept_code === key).length;
    return v + w + c;
  };

  if (boards.length === 0) {
    return (
      <div>
        <PageHeader title="Service Board" subtitle="ติดตามงานบริการและสัญญาที่กำลังจะถึง" />
        <EmptyState
          icon={ClipboardList}
          title="ยังไม่ได้รับมอบหมาย Service Board"
          description="ผู้ดูแลระบบยังไม่ได้เพิ่มคุณเข้าบอร์ดบริการใด — ไปที่ ตั้งค่า → Service Board เพื่อมอบหมาย"
        />
      </div>
    );
  }

  return (
    <div>
      <PageHeader
        title="Service Board"
        subtitle="ติดตามงานบริการที่เปิดอยู่ และรอบบริการตามสัญญาที่กำลังจะถึง"
      />

      {/* Board tabs. overflow-y-hidden: a sideways scroller scrolls down as
          well unless told not to, and the tabs' -mb-px gave it one pixel to
          scroll — enough for a swipe that starts on a tab to move the strip
          instead of the page. */}
      <div
        role="group"
        aria-label="บอร์ด"
        className="mb-4 flex gap-1 overflow-x-auto overflow-y-hidden overscroll-x-contain border-b border-border"
      >
        {boards.map((b) => (
          <button
            key={b.value}
            type="button"
            aria-pressed={active === b.value}
            onClick={() => setActive(b.value)}
            className={cn(
              // The ring is drawn inside: the strip clips what spills out.
              "relative -mb-px inline-flex shrink-0 items-center whitespace-nowrap rounded-t-md border-b-2 px-4 py-2 text-sm font-medium transition-colors pointer-coarse:min-h-11",
              "active:bg-muted/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
              active === b.value
                ? "border-primary text-primary"
                : "border-transparent text-muted-foreground hover:bg-muted/60 hover:text-foreground"
            )}
          >
            {b.label}
            <span className="ml-2 rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">
              {countFor(b.value)}
            </span>
          </button>
        ))}
      </div>

      {/* One toolbar: on a phone the two controls stack with a small gap, on
          anything wider they share the line. */}
      <div className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-2">
        {/* Same board, two ways of asking: what is next, and what does the
            week of the 14th look like. */}
        <div
          role="group"
          aria-label="มุมมอง"
          className="inline-flex h-(--control-h) shrink-0 overflow-hidden rounded-md border border-border"
        >
          {[
            { on: false, icon: List, label: "รายการ" },
            { on: true, icon: CalendarDays, label: "ปฏิทิน" },
          ].map((v) => (
            <button
              key={v.label}
              type="button"
              aria-pressed={asCalendar === v.on}
              onClick={() => setAsCalendar(v.on)}
              className={cn(
                // The ring is drawn inside: the group clips what spills out.
                "inline-flex items-center gap-1.5 whitespace-nowrap px-3 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                asCalendar === v.on
                  ? "bg-primary text-primary-foreground focus-visible:ring-white/80 active:opacity-90"
                  : "text-muted-foreground hover:bg-muted hover:text-foreground active:bg-muted/70"
              )}
            >
              <v.icon className="h-4 w-4" /> {v.label}
            </button>
          ))}
        </div>

        {/* Which cards are on — each one can be switched off. */}
        <ChipRow label="แสดง">
          {CARDS.filter((c) => !asCalendar || onCalendar(c.key)).map((c) => {
            const on = shows(c.key);
            return (
              <Chip key={c.key} active={on} onClick={() => toggleCard(c.key)}>
                {on ? <Check className="h-3.5 w-3.5" /> : null}
                {c.label}
              </Chip>
            );
          })}
        </ChipRow>

        {asCalendar ? (
          <p className="basis-full text-xs text-muted-foreground">
            ปฏิทินแสดงรอบบริการและใบงานที่นัดหมายแล้ว — เคสและใบงานที่ยังไม่นัดหมายดูได้ในมุมมองรายการ
          </p>
        ) : null}
      </div>

      {asCalendar ? (
        calendarCount === 0 ? (
          <p className="rounded-lg border border-dashed border-border px-4 py-10 text-center text-sm text-muted-foreground">
            ปิดการแสดงทั้งรอบบริการและใบงานอยู่ — กดที่ &ldquo;รอบบริการ&rdquo; หรือ &ldquo;ใบงาน&rdquo; ด้านบนเพื่อเปิด
          </p>
        ) : (
          <MonthCalendar items={calendarItems} />
        )
      ) : visibleCount === 0 ? (
        <p className="rounded-lg border border-dashed border-border px-4 py-10 text-center text-sm text-muted-foreground">
          ปิดการแสดงทุกการ์ดอยู่ — กดที่ &ldquo;รอบบริการ&rdquo; &ldquo;เคส&rdquo; หรือ &ldquo;ใบงาน&rdquo; ด้านบนเพื่อเปิด
        </p>
      ) : null}

      <div
        className={cn(
          // grid-cols-1 is minmax(0,1fr): with no template the one column grew
          // to the longest title on the board and took the page with it.
          "grid grid-cols-1 gap-6",
          // A single list across a wide screen is a title at one edge and
          // nothing until the other.
          visibleCount === 1 && "max-w-3xl",
          visibleCount === 2 && "md:grid-cols-2",
          visibleCount === 3 && "md:grid-cols-2 xl:grid-cols-3",
          (asCalendar || visibleCount === 0) && "hidden"
        )}
      >
        {/* Upcoming service visits */}
        <section className={cn(!shows("visits") && "hidden", "min-w-0 rounded-lg border border-border bg-card p-4 shadow-sm")}>
          <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold">
            <Repeat className="h-4 w-4 shrink-0 text-primary" /> รอบบริการที่จะถึง ({boardVisits.length})
          </h2>
          {boardVisits.length === 0 ? (
            <p className="py-4 text-center text-sm text-muted-foreground">ไม่มีรอบบริการค้าง</p>
          ) : (
            <ul className="space-y-2">
              {boardVisits.slice(0, visitLimit).map((v) => {
                const c = contractMap.get(v.contract_id);
                const overdue = isOverdue(v.due_date);
                return (
                  <li key={v.id}>
                    <Link
                      href={`/service-contracts/${v.contract_id}`}
                      className={cn(ROW, "flex items-start gap-3")}
                    >
                      <CalendarClock
                        className={cn(
                          "mt-0.5 h-4 w-4 shrink-0",
                          overdue ? "text-destructive" : "text-muted-foreground"
                        )}
                      />
                      <div className="min-w-0 flex-1">
                        {/* The title has the line to itself: beside the due
                            date it was cut before the site name, which is the
                            part that tells one round from the next. */}
                        <LinkPendingLabel className={ROW_TITLE}>{contractLabel(c)}</LinkPendingLabel>
                        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                          <span className="whitespace-nowrap">รอบที่ {v.seq}</span>
                          <Badge tone={overdue ? "danger" : "info"}>
                            {overdue ? "เลยกำหนด " : "ครบกำหนด "}
                            {fmtDate(v.due_date)}
                          </Badge>
                        </div>
                      </div>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
          <ShowMore
            shown={Math.min(visitLimit, boardVisits.length)}
            total={boardVisits.length}
            onMore={() => setVisitLimit((n) => Math.min(n + PAGE, MAX))}
            restHref="/service-contracts"
            restLabel="ดูทั้งหมดที่สัญญาบริการ"
          />
        </section>

        {/* Open cases — what customers have reported and is not closed yet */}
        <section className={cn(!shows("cases") && "hidden", "min-w-0 rounded-lg border border-border bg-card p-4 shadow-sm")}>
          <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold">
            <LifeBuoy className="h-4 w-4 shrink-0 text-primary" /> เคสที่เปิดอยู่ (
            {shownCases.length === boardCases.length
              ? boardCases.length
              : `${shownCases.length} จาก ${boardCases.length}`}
            )
          </h2>
          {boardCases.length > 0 ? (
            <div className="mb-3 space-y-2">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  value={caseQuery}
                  onChange={(e) => pickCases(() => setCaseQuery(e.target.value))}
                  placeholder="ค้นหาเลขเคส หัวข้อ ไซต์ ผู้แจ้ง…"
                  aria-label="ค้นหาเคส"
                  enterKeyHint="search"
                  className="pl-9"
                />
              </div>
              <ChipRow aria-label="สถานะเคส" oneLine>
                <Chip
                  active={caseShow === "all"}
                  onClick={() => pickCases(() => setCaseShow("all"))}
                  count={caseByType.length}
                >
                  ทั้งหมด
                </Chip>
                {caseStatuses.map((s) => (
                  <Chip
                    key={s.value}
                    active={caseShow === s.value}
                    onClick={() => pickCases(() => setCaseShow(s.value))}
                    count={caseByType.filter((c) => c.status === s.value).length}
                  >
                    {s.label}
                  </Chip>
                ))}
                {boardCases.some((c) => c.sla_priority) ? (
                  <Chip
                    active={caseShow === "overdue"}
                    onClick={() => pickCases(() => setCaseShow("overdue"))}
                    count={now === null ? undefined : caseByType.filter(caseOverdue).length}
                  >
                    เลยกำหนด SLA
                  </Chip>
                ) : null}
              </ChipRow>
              {caseTypes.length > 1 ? (
                <ChipRow aria-label="ประเภทเคส" oneLine>
                  <Chip
                    active={caseType === "all"}
                    onClick={() => pickCases(() => setCaseType("all"))}
                    count={caseByShow.length}
                  >
                    ทุกประเภท
                  </Chip>
                  {caseTypes.map((t) => (
                    <Chip
                      key={t}
                      active={caseType === t}
                      onClick={() => pickCases(() => setCaseType(t))}
                      count={caseByShow.filter((c) => c.case_type === t).length}
                    >
                      {typeLabel(t)}
                    </Chip>
                  ))}
                </ChipRow>
              ) : null}
            </div>
          ) : null}
          {boardCases.length === 0 ? (
            <p className="py-4 text-center text-sm text-muted-foreground">ไม่มีเคสที่เปิดอยู่</p>
          ) : shownCases.length === 0 ? (
            <p className="py-4 text-center text-sm text-muted-foreground">ไม่มีเคสที่ตรงกับตัวกรอง</p>
          ) : (
            <ul className="space-y-2">
              {shownCases.slice(0, caseLimit).map((c) => {
                const s = caseStatusMeta(c.status as CaseStatus);
                return (
                  <li key={c.id}>
                    <Link href={`/cases/${c.id}`} className={ROW}>
                      <div className={ROW_BADGES}>
                        <span className="whitespace-nowrap font-mono text-xs text-muted-foreground">
                          {caseCode(c)}
                        </span>
                        <Badge tone={s.tone}>{s.label}</Badge>
                        {c.case_type ? <Badge tone="info">{typeLabel(c.case_type)}</Badge> : null}
                        {(() => {
                          const p = slaMeta(c.sla_priority);
                          if (!p) return null;
                          const st = now === null ? null : slaState(c, c.responded_at, now);
                          return (
                            <>
                              <Badge tone={p.tone}>{p.short}</Badge>
                              {st ? <Badge tone={st.tone}>{st.label}</Badge> : null}
                            </>
                          );
                        })()}
                      </div>
                      <LinkPendingLabel className={cn(ROW_TITLE, "mt-1")}>{c.subject}</LinkPendingLabel>
                      <div className="mt-0.5 truncate text-xs text-muted-foreground">
                        {[c.case_date ? fmtDate(c.case_date) : null, c.site, c.employee]
                          .filter(Boolean)
                          .join(" · ") || "—"}
                      </div>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
          <ShowMore
            shown={Math.min(caseLimit, shownCases.length)}
            total={shownCases.length}
            onMore={() => setCaseLimit((n) => Math.min(n + PAGE, MAX))}
            restHref="/cases"
            restLabel="ดูทั้งหมดที่เคส"
          />
        </section>

        {/* Open work orders */}
        <section className={cn(!shows("workOrders") && "hidden", "min-w-0 rounded-lg border border-border bg-card p-4 shadow-sm")}>
          <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold">
            <Wrench className="h-4 w-4 shrink-0 text-primary" /> ใบงานที่เปิดอยู่ (
            {shownWOs.length === boardWOs.length
              ? boardWOs.length
              : `${shownWOs.length} จาก ${boardWOs.length}`}
            )
          </h2>
          {boardWOs.length > 0 ? (
            <div className="mb-3 space-y-2">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  value={woQuery}
                  onChange={(e) => pickWOs(() => setWoQuery(e.target.value))}
                  placeholder="ค้นหาเลขใบงาน ชื่องาน ไซต์ ช่าง…"
                  aria-label="ค้นหาใบงาน"
                  enterKeyHint="search"
                  className="pl-9"
                />
              </div>
              <ChipRow aria-label="สถานะใบงาน" oneLine>
                <Chip
                  active={woShow === "all"}
                  onClick={() => pickWOs(() => setWoShow("all"))}
                  count={woByClass.length}
                >
                  ทั้งหมด
                </Chip>
                {woStatuses.map((s) => (
                  <Chip
                    key={s.value}
                    active={woShow === s.value}
                    onClick={() => pickWOs(() => setWoShow(s.value))}
                    count={woByClass.filter((w) => w.status === s.value).length}
                  >
                    {s.label}
                  </Chip>
                ))}
              </ChipRow>
              {woClasses.length > 1 ? (
                <ChipRow aria-label="ประเภทงาน" oneLine>
                  <Chip
                    active={woClass === "all"}
                    onClick={() => pickWOs(() => setWoClass("all"))}
                    count={woByShow.length}
                  >
                    ทุกประเภท
                  </Chip>
                  {woClasses.map((j) => (
                    <Chip
                      key={j.value}
                      active={woClass === j.value}
                      onClick={() => pickWOs(() => setWoClass(j.value))}
                      count={woByShow.filter((w) => w.job_class === j.value).length}
                    >
                      {j.label}
                    </Chip>
                  ))}
                </ChipRow>
              ) : null}
            </div>
          ) : null}
          {boardWOs.length === 0 ? (
            <p className="py-4 text-center text-sm text-muted-foreground">ไม่มีงานที่เปิดอยู่</p>
          ) : shownWOs.length === 0 ? (
            <p className="py-4 text-center text-sm text-muted-foreground">ไม่มีใบงานที่ตรงกับตัวกรอง</p>
          ) : (
            <ul className="space-y-2">
              {shownWOs.slice(0, woLimit).map((w) => {
                const s = statusMeta(w.status as never);
                const bm = w.billing ? billingMeta(w.billing) : undefined;
                return (
                  <li key={w.id}>
                    <Link href={`/work-orders/${w.id}`} className={ROW}>
                      <div className={ROW_BADGES}>
                        <span className="whitespace-nowrap font-mono text-xs text-muted-foreground">
                          {woCode(w)}
                        </span>
                        <Badge tone={s.tone}>{s.label}</Badge>
                        {w.job_class ? <Badge tone="info">{jobClassLabel(w.job_class)}</Badge> : null}
                        {bm ? <Badge tone={bm.tone}>{bm.label}</Badge> : null}
                      </div>
                      <LinkPendingLabel className={cn(ROW_TITLE, "mt-1")}>{w.title}</LinkPendingLabel>
                      <div className="mt-0.5 truncate text-xs text-muted-foreground">
                        {[
                          w.scheduled_start ? fmtDate(w.scheduled_start) : "ยังไม่นัดหมาย",
                          w.site,
                          techName(w.technician_id),
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </div>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
          <ShowMore
            shown={Math.min(woLimit, shownWOs.length)}
            total={shownWOs.length}
            onMore={() => setWoLimit((n) => Math.min(n + PAGE, MAX))}
            restHref="/work-orders"
            restLabel="ดูทั้งหมดที่ใบงาน"
          />
        </section>
      </div>
    </div>
  );
}

/**
 * The foot of a board list: how much of it is on screen, and the way to see
 * more of it.
 *
 * Silent when the whole list already fits, because a button that does nothing
 * is worse than no button. At the hundred-row ceiling it stops offering and
 * points at the page that can actually search the rest.
 */
function ShowMore({
  shown,
  total,
  onMore,
  restHref,
  restLabel,
}: {
  shown: number;
  total: number;
  onMore: () => void;
  restHref: string;
  restLabel: string;
}) {
  if (total <= shown) return null;
  const capped = shown >= MAX;
  return (
    <div className="mt-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t border-border pt-3 text-xs">
      <span className="whitespace-nowrap text-muted-foreground">
        แสดง {shown} จาก {total}
      </span>
      {capped ? (
        <Link
          href={restHref}
          className="inline-flex min-h-8 items-center rounded-md font-medium text-primary hover:underline active:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:min-h-10"
        >
          <LinkPendingLabel>{restLabel}</LinkPendingLabel>
        </Link>
      ) : (
        <Button type="button" variant="outline" size="sm" onClick={onMore}>
          แสดงเพิ่ม (+{Math.min(PAGE, Math.min(total, MAX) - shown)})
        </Button>
      )}
    </div>
  );
}
