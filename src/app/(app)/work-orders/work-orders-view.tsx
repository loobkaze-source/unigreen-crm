"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { format } from "date-fns";
import { th } from "date-fns/locale";
import {
  CalendarClock,
  LayoutList,
  Pencil,
  Plus,
  Search,
  Trash2,
  Wrench,
} from "lucide-react";
import type { WorkOrder as WorkOrderRecord, WorkOrderStatus } from "@/lib/database.types";
import { PageHeader } from "@/components/app/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { EmptyState } from "@/components/ui/empty-state";
import { Chip, ChipRow } from "@/components/ui/chip";
import {
  useDataTable,
  DataTableCardFilters,
  DataTableCardsFooter,
  DataTableFrame,
  DataTableHead,
  DataTableNoMatch,
  DataTableFilterToggle,
  DataTableSortSelect,
  ListCard,
  listCardsClass,
  listTableClass,
  type ColumnDef,
} from "@/components/ui/data-table";
import { cn } from "@/lib/utils";
import { SiteName } from "@/components/app/site-name";
import { bangkokDay, fmtDate, fmtDateTime, fmtTime } from "@/lib/format";
import {
  WO_STATUSES,
  WO_TYPES,
  billingMeta,
  jobClassLabel,
  jobClassesShort,
  priorityMeta,
  SEEKING,
  billingBadgeText,
  seekingTech,
  statusMeta,
  typeLabel,
  woCode,
} from "./constants";
import dynamic from "next/dynamic";
import type { Option } from "./work-order-modal";
import { deleteWorkOrder } from "./actions";
import { SERVICE_BOARDS } from "@/lib/departments";
import { AcceptMark } from "./accept-mark";
import { RunningSlaBadges } from "@/components/app/running-sla";
import type { RunningSla } from "@/lib/sla";
import { useStoredChoice } from "@/lib/use-stored-choice";
import { useNow } from "@/lib/use-now";
import type { Sort } from "@/components/ui/data-table";

/** Today, then the days ahead nearest first, then the past; see Sort.soonest. */
const SOONEST: NonNullable<Sort> = { key: "scheduled_start", dir: "asc", soonest: true };

/** Filter value for jobs with no board — not a real board key. */
const NO_BOARD = "__none__";
const BOARD_CHOICES: readonly string[] = ["all", ...SERVICE_BOARDS.map((b) => b.value), NO_BOARD];
/** A listed job, and whether รับงาน was pressed for its technician. */
type WorkOrder = WorkOrderRecord & { accepted_for?: boolean };

/** Chip value for หาช่าง, which is read from accepted_at, not a stored status. */
const SEEKING_CHIP = "seeking";
type StatusChoice = WorkOrderStatus | "all" | typeof SEEKING_CHIP;
const STATUS_CHOICES: readonly StatusChoice[] = [
  "all",
  SEEKING_CHIP,
  ...WO_STATUSES.map((s) => s.value),
];

/** หาช่าง beside the status, ปฏิเสธงาน included: that job needs a technician too. */
function SeekingBadge({ w }: { w: WorkOrder }) {
  return seekingTech(w) ? (
    <Badge tone={SEEKING.tone}>{SEEKING.label}</Badge>
  ) : null;
}

// Loaded on demand — the 500-line modal stays out of the list page's chunk,
// and its pickers' options are fetched when it opens (form-options.ts).
const WorkOrderModal = dynamic(
  () => import("./work-order-modal-loader").then((m) => m.WorkOrderModalLoader),
  { ssr: false }
);

export function WorkOrdersView({
  canCreate,
  workOrders,
  technicians,
  companyNames,
  siteNames,
  customerNos,
  slaByWo,
  assetIdsByWo,
  initialQuery = "",
  initialCaseId = null,
  initialVisit = null,
  limitHit = false,
  openAlwaysShown = false,
}: {
  /** A Project Manager reads the jobs but raises none. */
  canCreate: boolean;
  workOrders: WorkOrder[];
  technicians: Option[];
  /** company id → name, for the companies on the listed jobs only. */
  companyNames: Record<string, string>;
  /** site id → name, for the sites of the listed jobs only. */
  siteNames: Record<string, string>;
  /** The customer's own number for each job that has one, by job id. */
  customerNos?: Record<string, string>;
  /** The running SLA of each หาช่าง job's case, by job id. */
  slaByWo?: Record<string, RunningSla>;
  assetIdsByWo: Record<string, string[]>;
  initialQuery?: string;
  /** Set by ?case=… — open the form already filled in from that case. */
  initialCaseId?: string | null;
  /** Set by ?visit=… — raise a job for that round of a contract. */
  initialVisit?: { id: string; seq: number; due_date: string; contract_id: string } | null;
  limitHit?: boolean;
  /** Every unfinished job is loaded however old; only finished ones are cut. */
  openAlwaysShown?: boolean;
}) {
  const router = useRouter();
  const [query, setQuery] = useState(initialQuery);

  // Mirror the search box into ?q= (debounced) so the server can search the
  // whole table — the list itself is capped to the newest rows. State rather
  // than a ref so the back/forward resync below can read it during render.
  const [lastPushedQ, setLastPushedQ] = useState(initialQuery);
  useEffect(() => {
    const t = setTimeout(() => {
      const q = query.trim();
      if (q === lastPushedQ) return;
      setLastPushedQ(q);
      router.replace(q ? `/work-orders?q=${encodeURIComponent(q)}` : "/work-orders", {
        scroll: false,
      });
    }, 300);
    return () => clearTimeout(t);
  }, [query, router, lastPushedQ]);
  // Opens on ใหม่, the jobs nobody has scheduled yet; after that, on the
  // status picked last time in this browser.
  const [statusFilter, setStatusFilter] = useStoredChoice<StatusChoice>(
    "work-orders.status",
    STATUS_CHOICES,
    "new"
  );
  // สังกัดงาน — the service board a job belongs to. NO_BOARD catches the few
  // jobs filed before boards existed, so they can still be found. Remembered,
  // like the cases page: each person mostly works one board.
  const [boardFilter, setBoardFilter] = useStoredChoice<string>(
    "work-orders.board",
    BOARD_CHOICES,
    "all"
  );
  const [tab, setTab] = useState<"list" | "schedule">("list");
  // Opening straight into the form is the whole point of arriving with a case.
  const [open, setOpen] = useState(!!initialCaseId || !!initialVisit);
  const [editing, setEditing] = useState<WorkOrder | null>(null);
  const [, startTransition] = useTransition();

  // A client-side navigation to ?case= / ?visit= while this view is already
  // mounted changes the props without a remount — open the form then too.
  const caseVisitKey = `${initialCaseId ?? ""}|${initialVisit?.id ?? ""}`;
  const [prevCaseVisit, setPrevCaseVisit] = useState(caseVisitKey);
  if (prevCaseVisit !== caseVisitKey) {
    setPrevCaseVisit(caseVisitKey);
    if (initialCaseId || initialVisit) {
      setEditing(null);
      setOpen(true);
    }
  }

  // Back/forward restoring a different ?q= re-renders with a new initialQuery
  // this box never typed — adopt it, but never clobber keystrokes newer than
  // our own last push.
  const [prevInitialQuery, setPrevInitialQuery] = useState(initialQuery);
  if (prevInitialQuery !== initialQuery) {
    setPrevInitialQuery(initialQuery);
    if (initialQuery !== lastPushedQ) {
      setLastPushedQ(initialQuery);
      setQuery(initialQuery);
    }
  }

  const techName = useMemo(() => {
    const m = new Map(technicians.map((t) => [t.id, t.name]));
    return (id: string | null) => (id ? m.get(id) : undefined);
  }, [technicians]);
  const companyName = useMemo(
    () => (id: string | null) => (id ? companyNames[id] : undefined),
    [companyNames]
  );
  const siteName = useMemo(
    () => (id: string | null) => (id ? siteNames[id] : undefined),
    [siteNames]
  );

  // Counted over the loaded jobs before any other filter, so each chip says
  // how much work that board holds. "ไม่ระบุ" shows only when such jobs exist.
  const boardCounts = useMemo(() => {
    const m = new Map<string, number>();
    for (const w of workOrders) {
      const k = w.board_key ?? NO_BOARD;
      m.set(k, (m.get(k) ?? 0) + 1);
    }
    return m;
  }, [workOrders]);
  // A remembered "ไม่ระบุ" once no such job is left would filter to an empty
  // list with its chip gone — fall back to everything then.
  const board =
    boardFilter === NO_BOARD && !boardCounts.get(NO_BOARD) ? "all" : boardFilter;

  // The board and the search, before the status: what each status chip counts.
  const inBoard = useMemo(() => {
    const q = query.trim().toLowerCase();
    return workOrders.filter((w) => {
      if (board !== "all" && (w.board_key ?? NO_BOARD) !== board) return false;
      if (!q) return true;
      return (
        w.title.toLowerCase().includes(q) ||
        woCode(w).toLowerCase().includes(q) ||
        (customerNos?.[w.id] || "").toLowerCase().includes(q) ||
        (w.site_address || "").toLowerCase().includes(q)
      );
    });
  }, [workOrders, query, board, customerNos]);
  const statusCounts = useMemo(() => {
    const m = new Map<string, number>();
    for (const w of inBoard) m.set(w.status, (m.get(w.status) ?? 0) + 1);
    return m;
  }, [inBoard]);
  const filtered = useMemo(
    () =>
      statusFilter === "all"
        ? inBoard
        : statusFilter === SEEKING_CHIP
          ? inBoard.filter(seekingTech)
          : inBoard.filter((w) => w.status === statusFilter),
    [inBoard, statusFilter]
  );

  const columns = useMemo<ColumnDef<WorkOrder>[]>(
    () => [
      {
        key: "title",
        header: "เลขที่ / งาน",
        // Sorted and filtered by what the cell actually prints: the code people
        // quote and the job's name. Filtering only the title left the column's
        // own number unsearchable in the box under it.
        sortAccessor: (w) => woCode(w),
        filter: {
          kind: "text",
          accessor: (w) => `${woCode(w)} ${customerNos?.[w.id] ?? ""} ${w.title}`,
        },
      },
      {
        key: "site",
        header: "ไซต์ / ลูกค้า",
        sortAccessor: (w) => siteName(w.site_id) ?? null,
        // Typed, not picked: the cell prints two names, and either finds the job.
        filter: {
          kind: "text",
          accessor: (w) => `${siteName(w.site_id) ?? ""} ${companyName(w.company_id) ?? ""}`,
        },
      },
      {
        key: "type",
        header: "ประเภท",
        sortAccessor: (w) => typeLabel(w.type),
        filter: {
          kind: "select",
          accessor: (w) => w.type,
          options: WO_TYPES.map((t) => ({ value: t.value, label: t.label })),
        },
      },
      {
        key: "status",
        header: "สถานะ",
        sortAccessor: (w) => statusMeta(w.status).label,
      }, // filtered via the status chips above
      {
        key: "technician",
        header: "ช่าง",
        sortAccessor: (w) => techName(w.technician_id) ?? null,
        filter: {
          kind: "select",
          accessor: (w) => techName(w.technician_id) ?? null,
          // De-duplicated: two technicians can share a name, and duplicate
          // option values collide as React keys.
          options: [...new Set(technicians.map((t) => t.name))].map((n) => ({
            value: n,
            label: n,
          })),
        },
      },
      {
        key: "scheduled_start",
        header: "นัดหมาย",
        sortAccessor: (w) => w.scheduled_start,
      },
      { key: "_actions", header: "" },
    ],
    [techName, technicians, companyName, siteName, customerNos]
  );
  // Opens on what is coming up: today's jobs first (all of today, so a 09:00
  // job stays at the top after nine), then the days ahead, then the past.
  const now = useNow();
  const startOfToday = now === null ? null : Date.parse(`${bangkokDay(new Date(now))}T00:00:00+07:00`);
  const table = useDataTable(filtered, columns, {
    initialSort: SOONEST,
    soonFrom: startOfToday,
  });

  // Agenda: scheduled grouped by date, then "ยังไม่นัดหมาย".
  // Uses table.matched — every row that passed the filters, not just the
  // current page: the schedule tab renders no pager, so building it from one
  // page silently hid everything past the newest 50 jobs.
  const agenda = useMemo(() => {
    const groups = new Map<string, WorkOrder[]>();
    const noDate: WorkOrder[] = [];
    [...table.matched]
      .sort((a, b) =>
        (a.scheduled_start || "").localeCompare(b.scheduled_start || "")
      )
      .forEach((w) => {
        if (!w.scheduled_start) return noDate.push(w);
        const key = bangkokDay(w.scheduled_start);
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key)!.push(w);
      });
    return { groups: [...groups.entries()], noDate };
  }, [table.matched]);

  function openCreate() {
    setEditing(null);
    setOpen(true);
  }
  /**
   * Closing drops ?case= as well, or the form would open itself again on the
   * next refresh — for a case that has had its work order by then.
   */
  function closeModal() {
    setOpen(false);
    if (initialCaseId || initialVisit) {
      // Drop ?case=/?visit= but keep the search the reader had typed.
      const q = query.trim();
      router.replace(q ? `/work-orders?q=${encodeURIComponent(q)}` : "/work-orders", {
        scroll: false,
      });
    }
  }
  function openEdit(w: WorkOrder, e: React.MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    setEditing(w);
    setOpen(true);
  }
  function remove(w: WorkOrder, e: React.MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    if (!confirm(`ลบใบสั่งงาน "${woCode(w)} ${w.title}"?`)) return;
    startTransition(async () => {
      const res = await deleteWorkOrder(w.id);
      if (!res.ok) alert(res.error);
      else router.refresh();
    });
  }

  return (
    <div>
      <PageHeader title="ใบงาน" subtitle="ใบสั่งงานสำรวจ ติดตั้ง และบำรุงรักษาหน้างาน">
        {/* The short label keeps the button on the title's row on a phone. */}
        {canCreate ? (
          <Button onClick={openCreate} aria-label="สร้างใบสั่งงาน">
            <Plus className="h-4 w-4" />
            <span className="sm:hidden">สร้าง</span>
            <span className="hidden sm:inline">สร้างใบสั่งงาน</span>
          </Button>
        ) : null}
      </PageHeader>

      {/* The container the card / table switch measures. It holds the toolbar
          and the list only: the form is drawn fixed over the whole screen, and
          a container would become the box it is fixed to. */}
      <div className="@container">
        <ChipRow label="สังกัดงาน" className="mb-3">
          <Chip
            active={board === "all"}
            onClick={() => setBoardFilter("all")}
            count={workOrders.length}
          >
            ทั้งหมด
          </Chip>
          {SERVICE_BOARDS.map((b) => (
            <Chip
              key={b.value}
              active={board === b.value}
              onClick={() => setBoardFilter(b.value)}
              count={boardCounts.get(b.value) ?? 0}
            >
              {b.label}
            </Chip>
          ))}
          {boardCounts.get(NO_BOARD) ? (
            <Chip
              active={board === NO_BOARD}
              onClick={() => setBoardFilter(NO_BOARD)}
              count={boardCounts.get(NO_BOARD)}
            >
              ไม่ระบุ
            </Chip>
          ) : null}
        </ChipRow>

        <div className="mb-3 flex flex-wrap items-center gap-2">
          {/* On a phone the search and the filter button share the first
              line, which leaves the second to the view switch and the sort
              picker: the three of them do not fit one line of 360px. From
              sm up all four are one wrapping row, the button after the
              switch — and the search keeps a floor there, or the other
              three would take the row and leave it a sliver. */}
          <div className="flex w-full items-center gap-2 sm:contents">
            <div className="relative min-w-0 flex-1 sm:min-w-[11rem] sm:max-w-xs">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="ค้นหางาน / เลขที่ / ที่อยู่…"
                aria-label="ค้นหาใบงาน"
                enterKeyHint="search"
                className="pl-9"
              />
            </div>
            {/* On both tabs: the column filters narrow the schedule as well
                as the list. Off the paper on the schedule, though: its
                printout has no filter row for the button to stand for. */}
            <DataTableFilterToggle
              table={table}
              cardsOnly={tab === "schedule"}
              className={cn("sm:order-1", tab === "schedule" && "print:hidden")}
            />
          </div>
          <div
            role="group"
            aria-label="มุมมอง"
            className="inline-flex h-(--control-h) shrink-0 overflow-hidden rounded-md border border-border bg-card shadow-sm"
          >
            <TabBtn active={tab === "list"} onClick={() => setTab("list")} icon={LayoutList}>
              รายการ
            </TabBtn>
            <TabBtn
              active={tab === "schedule"}
              onClick={() => setTab("schedule")}
              icon={CalendarClock}
            >
              กำหนดการ
            </TabBtn>
          </div>
          {/* Cards have no header to click; this is their sort, and it hides
              itself whenever the table shows. On a phone it takes what the
              view switch leaves of the row rather than a row of its own. */}
          {tab === "list" ? (
            <DataTableSortSelect
              table={table}
              className="min-w-28 flex-1 sm:order-1 sm:flex-none"
              options={[
                { label: "ใกล้นัดก่อน", sort: SOONEST },
                {
                  label: "ยังไม่นัดก่อน",
                  sort: { key: "scheduled_start", dir: "asc", blanksFirst: true },
                },
              ]}
            />
          ) : null}
        </div>

        <ChipRow aria-label="สถานะ" className="mb-4">
          <Chip
            active={statusFilter === "all"}
            onClick={() => setStatusFilter("all")}
            count={inBoard.length}
          >
            ทั้งหมด
          </Chip>
          <Chip
            active={statusFilter === SEEKING_CHIP}
            onClick={() => setStatusFilter(SEEKING_CHIP)}
            count={inBoard.filter(seekingTech).length}
          >
            {SEEKING.label}
          </Chip>
          {WO_STATUSES.map((s) => (
            <Chip
              key={s.value}
              active={statusFilter === s.value}
              onClick={() => setStatusFilter(s.value)}
              count={statusCounts.get(s.value) ?? 0}
            >
              {s.label}
            </Chip>
          ))}
        </ChipRow>

        {/* The schedule is cards on every screen and has no header row of its
            own, so there the filters show for a mouse as well. */}
        {workOrders.length ? (
          <DataTableCardFilters
            table={table}
            sourceRows={workOrders}
            always={tab === "schedule"}
          />
        ) : null}

        {workOrders.length === 0 ? (
          <EmptyState
            icon={Wrench}
            title="ยังไม่มีใบสั่งงาน"
            description={canCreate ? "สร้างใบสั่งงานแรกเพื่อมอบหมายงานหน้างานให้ทีมช่าง" : undefined}
            action={
              canCreate ? (
                <Button onClick={openCreate}>
                  <Plus className="h-4 w-4" /> สร้างใบสั่งงาน
                </Button>
              ) : undefined
            }
          />
        ) : tab === "list" ? (
          <>
            {/* Cards where the list is narrow or under a thumb: seven columns do
                not fit a phone and are cramped on a tablet. A card carries the
                same edit and delete as a table row, and the footer brings the
                pager with it, so every page can be reached from either shape. */}
            <div className={listCardsClass}>
              {table.rows.map((w) => (
                <JobCard
                  key={w.id}
                  w={w}
                  techName={techName(w.technician_id)}
                  companyName={companyName(w.company_id)}
                  siteName={siteName(w.site_id)}
                  customerNo={customerNos?.[w.id]}
                  sla={slaByWo?.[w.id]}
                  showDate
                  actions={
                    <JobActions
                      code={woCode(w)}
                      onEdit={(e) => openEdit(w, e)}
                      onDelete={(e) => remove(w, e)}
                    />
                  }
                />
              ))}
              <DataTableCardsFooter table={table} />
            </div>

            <DataTableFrame
              table={table}
              className={listTableClass}
              tableClassName="min-w-[58rem]"
            >
              <DataTableHead
                table={table}
                sourceRows={workOrders}
                headClassName="uppercase tracking-wide"
              />
              <tbody>
                {table.rows.map((w) => (
                  <WorkOrderRow
                    key={w.id}
                    w={w}
                    techName={techName(w.technician_id)}
                    companyName={companyName(w.company_id)}
                  siteName={siteName(w.site_id)}
                  customerNo={customerNos?.[w.id]}
                  sla={slaByWo?.[w.id]}
                    onEdit={(e) => openEdit(w, e)}
                    onDelete={(e) => remove(w, e)}
                  />
                ))}
                <DataTableNoMatch table={table} />
              </tbody>
            </DataTableFrame>
          </>
        ) : agenda.groups.length === 0 && agenda.noDate.length === 0 ? (
          <p className="rounded-lg border border-dashed border-border bg-card/50 px-4 py-10 text-center text-sm text-muted-foreground">
            ไม่พบรายการที่ตรงกับตัวกรอง — แก้คำค้นหรือตัวกรองด้านบนได้เลย
          </p>
        ) : (
          <div className="space-y-6">
            {agenda.groups.map(([date, items]) => (
              <div key={date}>
                <h3 className="mb-2 text-sm font-semibold">
                  {format(new Date(date), "EEEE", { locale: th })} {fmtDate(date)}
                </h3>
                <div className="space-y-2">
                  {items.map((w) => (
                    <JobCard
                      key={w.id}
                      w={w}
                      techName={techName(w.technician_id)}
                      companyName={companyName(w.company_id)}
                  siteName={siteName(w.site_id)}
                  customerNo={customerNos?.[w.id]}
                  sla={slaByWo?.[w.id]}
                    />
                  ))}
                </div>
              </div>
            ))}
            {agenda.noDate.length > 0 ? (
              <div>
                <h3 className="mb-2 text-sm font-semibold text-muted-foreground">
                  ยังไม่นัดหมาย
                </h3>
                <div className="space-y-2">
                  {agenda.noDate.map((w) => (
                    <JobCard
                      key={w.id}
                      w={w}
                      techName={techName(w.technician_id)}
                      companyName={companyName(w.company_id)}
                  siteName={siteName(w.site_id)}
                  customerNo={customerNos?.[w.id]}
                  sla={slaByWo?.[w.id]}
                    />
                  ))}
                </div>
              </div>
            ) : null}
          </div>
        )}

        {/* Under the list, where a reader who has run out of rows looks. */}
        {limitHit ? (
          <p className="mt-3 text-xs text-muted-foreground">
            {openAlwaysShown
              ? "แสดงงานที่ยังไม่เสร็จทุกงาน ส่วนงานที่เสร็จแล้วแสดงเฉพาะรายการล่าสุด — พิมพ์ค้นหาเพื่อหารายการที่เก่ากว่า"
              : "แสดงเฉพาะรายการล่าสุด — พิมพ์ค้นหาเพื่อหารายการที่เก่ากว่า"}
          </p>
        ) : null}
      </div>

      {open ? (
        <WorkOrderModal
          open={open}
          onClose={closeModal}
          editing={editing}
          technicians={technicians}
          initialCaseId={editing ? null : initialCaseId}
          initialVisit={editing ? null : initialVisit}
          assetIds={editing ? assetIdsByWo[editing.id] ?? [] : []}
          onSaved={() => {
            closeModal();
            router.refresh();
          }}
        />
      ) : null}
    </div>
  );
}

function WorkOrderRow({
  w,
  techName,
  companyName,
  siteName,
  customerNo,
  sla,
  onEdit,
  onDelete,
}: {
  w: WorkOrder;
  techName?: string;
  companyName?: string;
  siteName?: string;
  customerNo?: string;
  sla?: RunningSla;
  onEdit: (e: React.MouseEvent) => void;
  onDelete: (e: React.MouseEvent) => void;
}) {
  const s = statusMeta(w.status);
  return (
    <tr className="group border-b border-border last:border-0 hover:bg-muted/30">
      <td className="px-4 py-3">
        {/* A tablet on its side shows this table under a thumb. The link then
            takes in the cell's padding — the margin that undoes it leaves the
            row as tall as it was — so the target is the whole row's height. */}
        <Link
          href={`/work-orders/${w.id}`}
          className="block rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:-my-3 pointer-coarse:py-3"
        >
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="whitespace-nowrap font-mono text-xs text-muted-foreground">
              {woCode(w)}
            </span>
            <CustomerJobNo no={customerNo} />
            <PriorityBadge w={w} />
          </div>
          <div className="break-words font-medium hover:text-primary">{w.title}</div>
        </Link>
      </td>
      <td className="px-4 py-3">
        <div className={cn("break-words", siteName ? "font-medium" : "text-muted-foreground")}>
          {siteName ? <SiteName stored={siteName} /> : "—"}
        </div>
        {companyName ? (
          <div className="break-words text-xs text-muted-foreground">{companyName}</div>
        ) : null}
      </td>
      <td className="px-4 py-3 text-muted-foreground">
        <div>{typeLabel(w.type)}</div>
        {w.job_classes.length || w.billing ? (
          <div className="mt-1 flex flex-wrap gap-1">
            {w.job_classes.map((j) => (
              <Badge key={j} tone="info">{jobClassLabel(j)}</Badge>
            ))}
            {w.billing ? (
              <Badge tone={billingMeta(w.billing)?.tone ?? "muted"}>
                {billingBadgeText(w.billing)}
              </Badge>
            ) : null}
          </div>
        ) : null}
      </td>
      <td className="px-4 py-3">
        <div className="flex flex-wrap gap-1">
          <Badge tone={s.tone}>{s.label}</Badge>
          <SeekingBadge w={w} />
        </div>
      </td>
      <td className="px-4 py-3 text-muted-foreground">
        {techName || "—"}
        <AcceptMark w={w} named={!!techName} />
        {sla ? (
          <div className="mt-1">
            <RunningSlaBadges sla={sla} />
          </div>
        ) : null}
      </td>
      <td className="whitespace-nowrap px-4 py-3 tabular-nums text-muted-foreground">
        {w.scheduled_start ? fmtDateTime(w.scheduled_start) : "—"}
      </td>
      <td className="px-4 py-3">
        <div className="row-actions flex justify-end gap-1">
          <JobActions code={woCode(w)} onEdit={onEdit} onDelete={onDelete} />
        </div>
      </td>
    </tr>
  );
}

/**
 * Only the priorities that change what happens next get a badge: "ปกติ" and
 * "ต่ำ" on every job would bury the few that are urgent.
 */
function PriorityBadge({ w }: { w: WorkOrder }) {
  if (w.priority === "normal" || w.priority === "low") return null;
  const p = priorityMeta(w.priority);
  return <Badge tone={p.tone}>{p.label}</Badge>;
}

/**
 * Edit and delete for one job — the same pair at the end of a table row and
 * on a card. Icons alone, so each is named with the job it acts on.
 */
function JobActions({
  code,
  onEdit,
  onDelete,
}: {
  code: string;
  onEdit: (e: React.MouseEvent) => void;
  onDelete: (e: React.MouseEvent) => void;
}) {
  return (
    <>
      <Button
        variant="ghost"
        size="icon"
        onClick={onEdit}
        aria-label={`แก้ไข ${code}`}
        title="แก้ไข"
      >
        <Pencil className="h-4 w-4" />
      </Button>
      <Button
        variant="ghost"
        size="icon"
        onClick={onDelete}
        aria-label={`ลบ ${code}`}
        title="ลบ"
      >
        <Trash2 className="h-4 w-4 text-destructive" />
      </Button>
    </>
  );
}

/** The customer's own number for the job (their WO / JOB NO.), when it has one. */
function CustomerJobNo({ no }: { no?: string }) {
  if (!no) return null;
  return (
    <span
      className="whitespace-nowrap rounded border border-border px-1.5 font-mono text-xs text-foreground"
      title="เลข WO ของลูกค้า"
    >
      {no}
    </span>
  );
}

/**
 * One job as a card: the list's card view, and each line of the schedule.
 *
 * The schedule files its cards under a heading for the day, so there the card
 * leads with the time alone. The list runs across many days and holds jobs
 * with no appointment at all, so there (`showDate`) the card spells the
 * appointment out in full instead — a bare "09:00" says nothing without its
 * day.
 */
function JobCard({
  w,
  techName,
  companyName,
  siteName,
  customerNo,
  sla,
  showDate = false,
  actions,
}: {
  w: WorkOrder;
  techName?: string;
  companyName?: string;
  siteName?: string;
  customerNo?: string;
  sla?: RunningSla;
  showDate?: boolean;
  /** Edit / delete, for the list's cards; the schedule's carry none. */
  actions?: React.ReactNode;
}) {
  const s = statusMeta(w.status);
  return (
    <ListCard
      href={`/work-orders/${w.id}`}
      leading={
        showDate ? undefined : (
          <span
            className={cn(
              "block w-11 whitespace-nowrap text-center text-sm font-semibold tabular-nums",
              !w.scheduled_start && "text-muted-foreground"
            )}
          >
            {w.scheduled_start ? fmtTime(w.scheduled_start) : "--:--"}
          </span>
        )
      }
      code={woCode(w)}
      title={w.title}
      badges={
        <>
          <CustomerJobNo no={customerNo} />
          <Badge tone={s.tone}>{s.label}</Badge>
          <SeekingBadge w={w} />
          <RunningSlaBadges sla={sla} />
          <PriorityBadge w={w} />
        </>
      }
      meta={
        <>
          {showDate ? (
            <span className="whitespace-nowrap tabular-nums">
              {w.scheduled_start
                ? `นัดหมาย ${fmtDateTime(w.scheduled_start)}`
                : "ยังไม่นัดหมาย"}
            </span>
          ) : null}
          {/* The site, then whose it is, as in the table. Each gets a line to
              itself: at the end of the line below it would be the first cut. */}
          {siteName ? (
            <span className="min-w-0">
              <SiteName stored={siteName} className="truncate" />
            </span>
          ) : null}
          {companyName ? <span className="truncate">{companyName}</span> : null}
          {/* What the table's ประเภท column holds: the system, CM / PM, and
              who pays — in words: status and priority are the card's badges. */}
          <span className="truncate">
            {[typeLabel(w.type), jobClassesShort(w.job_classes), billingMeta(w.billing)?.label]
              .filter(Boolean)
              .join(" · ")}
          </span>
          <span className="truncate">
            {techName ? `ช่าง ${techName}` : "ยังไม่มอบหมายช่าง"}
            <AcceptMark w={w} named={!!techName} />
          </span>
        </>
      }
      actions={actions}
    />
  );
}

/** One side of the รายการ / กำหนดการ switch; the group around it is the frame. */
function TabBtn({
  active,
  onClick,
  icon: Icon,
  children,
}: {
  active: boolean;
  onClick: () => void;
  icon: React.ComponentType<{ className?: string }>;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        // The ring is drawn inside: the group clips what spills out.
        "inline-flex items-center gap-1.5 whitespace-nowrap px-3 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
        active
          ? "bg-primary text-primary-foreground focus-visible:ring-white/80 active:opacity-90"
          : "text-muted-foreground hover:bg-muted hover:text-foreground active:bg-muted/70"
      )}
    >
      {/* Words alone on a phone, where the sort picker shares this row. */}
      <Icon className="hidden h-4 w-4 sm:block" />
      {children}
    </button>
  );
}
