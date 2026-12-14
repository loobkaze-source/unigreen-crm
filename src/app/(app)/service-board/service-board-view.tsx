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
  Wrench,
} from "lucide-react";
import { PageHeader } from "@/components/app/page-header";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { cn } from "@/lib/utils";
import { bangkokDay, fmtDate } from "@/lib/format";
import { statusMeta, woCode, jobClassLabel, billingMeta, typeLabel } from "../work-orders/constants";
import { caseStatusMeta } from "../cases/constants";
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
  const [visitLimit, setVisitLimit] = useState(PAGE);
  const [woLimit, setWoLimit] = useState(PAGE);
  const [caseLimit, setCaseLimit] = useState(PAGE);
  const now = useNow();
  // Switching department starts both lists over — carrying a "showing 100"
  // into a board with six rows on it just looks broken.
  const [shownFor, setShownFor] = useState(active);
  if (shownFor !== active) {
    setShownFor(active);
    setVisitLimit(PAGE);
    setWoLimit(PAGE);
    setCaseLimit(PAGE);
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
  const boardWOs = useMemo(
    () => workOrders.filter((w) => w.board_key === active),
    [workOrders, active]
  );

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

      {/* Board tabs */}
      <div className="mb-4 flex gap-1 overflow-x-auto border-b border-border">
        {boards.map((b) => (
          <button
            key={b.value}
            onClick={() => setActive(b.value)}
            className={cn(
              "relative -mb-px whitespace-nowrap border-b-2 px-4 py-2 text-sm font-medium transition-colors",
              active === b.value
                ? "border-primary text-primary"
                : "border-transparent text-muted-foreground hover:text-foreground"
            )}
          >
            {b.label}
            <span className="ml-2 rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">
              {countFor(b.value)}
            </span>
          </button>
        ))}
      </div>

      {/* Same board, two ways of asking: what is next, and what does the week
          of the 14th look like. */}
      <div className="mb-4 inline-flex rounded-md border border-border p-0.5">
        {[
          { on: false, icon: List, label: "รายการ" },
          { on: true, icon: CalendarDays, label: "ปฏิทิน" },
        ].map((v) => (
          <button
            key={v.label}
            type="button"
            onClick={() => setAsCalendar(v.on)}
            className={cn(
              "inline-flex items-center gap-1.5 rounded px-3 py-1.5 text-sm font-medium transition-colors",
              asCalendar === v.on
                ? "bg-primary text-white"
                : "text-muted-foreground hover:text-foreground"
            )}
          >
            <v.icon className="h-4 w-4" /> {v.label}
          </button>
        ))}
      </div>

      {/* Which cards are on — each one can be switched off. */}
      <div className="mb-4 ml-0 inline-flex flex-wrap items-center gap-1 sm:ml-3">
        <span className="mr-1 text-xs text-muted-foreground">แสดง</span>
        {CARDS.map((c) => {
          const on = shows(c.key);
          return (
            <button
              key={c.key}
              type="button"
              aria-pressed={on}
              onClick={() => toggleCard(c.key)}
              className={cn(
                "inline-flex items-center gap-1 rounded-full border px-3 py-1 text-xs font-medium transition-colors",
                on
                  ? "border-primary bg-primary/10 text-primary"
                  : "border-border bg-card text-muted-foreground hover:bg-muted"
              )}
            >
              {on ? <Check className="h-3 w-3" /> : null}
              {c.label}
            </button>
          );
        })}
      </div>

      {visibleCount === 0 ? (
        <p className="rounded-lg border border-dashed border-border py-10 text-center text-sm text-muted-foreground">
          ปิดการแสดงทุกการ์ดอยู่ — กดที่ &ldquo;รอบบริการ&rdquo; &ldquo;เคส&rdquo; หรือ &ldquo;ใบงาน&rdquo; ด้านบนเพื่อเปิด
        </p>
      ) : asCalendar ? (
        <MonthCalendar items={calendarItems} />
      ) : null}

      <div
        className={cn(
          "grid gap-6",
          visibleCount === 2 && "lg:grid-cols-2",
          visibleCount === 3 && "lg:grid-cols-2 xl:grid-cols-3",
          (asCalendar || visibleCount === 0) && "hidden"
        )}
      >
        {/* Upcoming service visits */}
        <section className={cn(!shows("visits") && "hidden", "rounded-lg border border-border bg-card p-4 shadow-sm")}>
          <div className="mb-3 flex items-center gap-2 text-sm font-medium">
            <Repeat className="h-4 w-4 text-primary" /> รอบบริการที่จะถึง ({boardVisits.length})
          </div>
          {boardVisits.length === 0 ? (
            <p className="py-4 text-center text-sm text-muted-foreground">ไม่มีรอบบริการค้าง</p>
          ) : (
            <ul className="space-y-2">
              {boardVisits.slice(0, visitLimit).map((v) => {
                const c = contractMap.get(v.contract_id);
                const overdue = isOverdue(v.due_date);
                return (
                  <li
                    key={v.id}
                    className="flex items-center gap-3 rounded-md border border-border px-3 py-2"
                  >
                    <CalendarClock
                      className={cn(
                        "h-4 w-4 shrink-0",
                        overdue ? "text-destructive" : "text-muted-foreground"
                      )}
                    />
                    <div className="min-w-0 flex-1">
                      {/* block: `truncate` is overflow:hidden, which an inline
                          <a> ignores — the title ran on under the date badge
                          instead of ending in an ellipsis. */}
                      <Link
                        href={`/service-contracts/${v.contract_id}`}
                        className="block truncate text-sm font-medium hover:text-primary"
                      >
                        {contractLabel(c)}
                      </Link>
                      <div className="text-xs text-muted-foreground">รอบที่ {v.seq}</div>
                    </div>
                    <Badge className="shrink-0 whitespace-nowrap" tone={overdue ? "danger" : "info"}>
                      {overdue ? "เลยกำหนด " : "ครบกำหนด "}
                      {fmtDate(v.due_date)}
                    </Badge>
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
        <section className={cn(!shows("cases") && "hidden", "rounded-lg border border-border bg-card p-4 shadow-sm")}>
          <div className="mb-3 flex items-center gap-2 text-sm font-medium">
            <LifeBuoy className="h-4 w-4 text-primary" /> เคสที่เปิดอยู่ ({boardCases.length})
          </div>
          {boardCases.length === 0 ? (
            <p className="py-4 text-center text-sm text-muted-foreground">ไม่มีเคสที่เปิดอยู่</p>
          ) : (
            <ul className="space-y-2">
              {boardCases.slice(0, caseLimit).map((c) => {
                const s = caseStatusMeta(c.status as CaseStatus);
                return (
                  <li key={c.id} className="rounded-md border border-border px-3 py-2">
                    <Link href={`/cases/${c.id}`} className="block">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-xs text-muted-foreground">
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
                      <div className="mt-0.5 truncate text-sm font-medium hover:text-primary">
                        {c.subject}
                      </div>
                      <div className="truncate text-xs text-muted-foreground">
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
            shown={Math.min(caseLimit, boardCases.length)}
            total={boardCases.length}
            onMore={() => setCaseLimit((n) => Math.min(n + PAGE, MAX))}
            restHref="/cases"
            restLabel="ดูทั้งหมดที่เคส"
          />
        </section>

        {/* Open work orders */}
        <section className={cn(!shows("workOrders") && "hidden", "rounded-lg border border-border bg-card p-4 shadow-sm")}>
          <div className="mb-3 flex items-center gap-2 text-sm font-medium">
            <Wrench className="h-4 w-4 text-primary" /> ใบงานที่เปิดอยู่ ({boardWOs.length})
          </div>
          {boardWOs.length === 0 ? (
            <p className="py-4 text-center text-sm text-muted-foreground">ไม่มีงานที่เปิดอยู่</p>
          ) : (
            <ul className="space-y-2">
              {boardWOs.slice(0, woLimit).map((w) => {
                const s = statusMeta(w.status as never);
                const bm = w.billing ? billingMeta(w.billing) : undefined;
                return (
                  <li key={w.id} className="rounded-md border border-border px-3 py-2">
                    <Link href={`/work-orders/${w.id}`} className="block">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-xs text-muted-foreground">
                          {woCode(w)}
                        </span>
                        <Badge tone={s.tone}>{s.label}</Badge>
                        {w.job_class ? <Badge tone="info">{jobClassLabel(w.job_class)}</Badge> : null}
                        {bm ? <Badge tone={bm.tone}>{bm.label}</Badge> : null}
                      </div>
                      <div className="mt-0.5 truncate text-sm font-medium hover:text-primary">
                        {w.title}
                      </div>
                      <div className="text-xs text-muted-foreground">
                        {[
                          w.scheduled_start ? fmtDate(w.scheduled_start) : null,
                          techName(w.technician_id),
                        ]
                          .filter(Boolean)
                          .join(" · ") || "ยังไม่นัดหมาย"}
                      </div>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
          <ShowMore
            shown={Math.min(woLimit, boardWOs.length)}
            total={boardWOs.length}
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
    <div className="mt-3 flex items-center justify-between gap-3 border-t border-border pt-3 text-xs">
      <span className="text-muted-foreground">
        แสดง {shown} จาก {total}
      </span>
      {capped ? (
        <Link href={restHref} className="font-medium text-primary hover:underline">
          {restLabel}
        </Link>
      ) : (
        <button
          type="button"
          onClick={onMore}
          className="rounded-md border border-border px-3 py-1.5 font-medium hover:bg-muted"
        >
          แสดงเพิ่ม (+{Math.min(PAGE, Math.min(total, MAX) - shown)})
        </button>
      )}
    </div>
  );
}
