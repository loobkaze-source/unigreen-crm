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
import type { WorkOrder, WorkOrderStatus } from "@/lib/database.types";
import { PageHeader } from "@/components/app/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { EmptyState } from "@/components/ui/empty-state";
import {
  useDataTable,
  DataTablePager,
  DataTableHead,
  DataTableNoMatch,
  DataTableFilterToggle,
  type ColumnDef,
} from "@/components/ui/data-table";
import { cn } from "@/lib/utils";
import { bangkokDay, fmtDate, fmtDateTime, fmtTime } from "@/lib/format";
import {
  WO_STATUSES,
  WO_TYPES,
  billingMeta,
  jobClassLabel,
  priorityMeta,
  statusMeta,
  typeLabel,
  woCode,
} from "./constants";
import dynamic from "next/dynamic";
import type { Option } from "./work-order-modal";
import { deleteWorkOrder } from "./actions";
import { SERVICE_BOARDS } from "@/lib/departments";
import { useStoredChoice } from "@/lib/use-stored-choice";

/** Filter value for jobs with no board — not a real board key. */
const NO_BOARD = "__none__";
const BOARD_CHOICES: readonly string[] = ["all", ...SERVICE_BOARDS.map((b) => b.value), NO_BOARD];
const STATUS_CHOICES: readonly (WorkOrderStatus | "all")[] = [
  "all",
  ...WO_STATUSES.map((s) => s.value),
];

// Loaded on demand — the 500-line modal stays out of the list page's chunk,
// and its pickers' options are fetched when it opens (form-options.ts).
const WorkOrderModal = dynamic(
  () => import("./work-order-modal-loader").then((m) => m.WorkOrderModalLoader),
  { ssr: false }
);

export function WorkOrdersView({
  workOrders,
  technicians,
  companyNames,
  assetIdsByWo,
  initialQuery = "",
  initialCaseId = null,
  initialVisit = null,
  limitHit = false,
  openAlwaysShown = false,
}: {
  workOrders: WorkOrder[];
  technicians: Option[];
  /** company id → name, for the companies on the listed jobs only. */
  companyNames: Record<string, string>;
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
  const [statusFilter, setStatusFilter] = useStoredChoice<WorkOrderStatus | "all">(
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

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return workOrders.filter((w) => {
      if (board !== "all" && (w.board_key ?? NO_BOARD) !== board) return false;
      if (statusFilter !== "all" && w.status !== statusFilter) return false;
      if (!q) return true;
      return (
        w.title.toLowerCase().includes(q) ||
        woCode(w).toLowerCase().includes(q) ||
        (w.site_address || "").toLowerCase().includes(q)
      );
    });
  }, [workOrders, query, statusFilter, board]);

  const columns = useMemo<ColumnDef<WorkOrder>[]>(
    () => [
      {
        key: "title",
        header: "เลขที่ / งาน",
        // Sorted and filtered by what the cell actually prints: the code people
        // quote, the job's name, and whose it is. Filtering only the title left
        // the column's own number unsearchable in the box under it.
        sortAccessor: (w) => woCode(w),
        filter: {
          kind: "text",
          accessor: (w) => `${woCode(w)} ${w.title} ${companyName(w.company_id) ?? ""}`,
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
    [techName, technicians, companyName]
  );
  const table = useDataTable(filtered, columns, {
    initialSort: { key: "scheduled_start", dir: "desc" },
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
        <Button onClick={openCreate}>
          <Plus className="h-4 w-4" /> สร้างใบสั่งงาน
        </Button>
      </PageHeader>

      <div className="mb-3 flex flex-wrap items-center gap-1">
        <span className="mr-1 text-xs font-medium text-muted-foreground">สังกัดงาน</span>
        <Chip active={board === "all"} onClick={() => setBoardFilter("all")}>
          ทั้งหมด ({workOrders.length})
        </Chip>
        {SERVICE_BOARDS.map((b) => (
          <Chip
            key={b.value}
            active={board === b.value}
            onClick={() => setBoardFilter(b.value)}
          >
            {b.label} ({boardCounts.get(b.value) ?? 0})
          </Chip>
        ))}
        {boardCounts.get(NO_BOARD) ? (
          <Chip active={board === NO_BOARD} onClick={() => setBoardFilter(NO_BOARD)}>
            ไม่ระบุ ({boardCounts.get(NO_BOARD)})
          </Chip>
        ) : null}
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="relative max-w-xs flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="ค้นหางาน / เลขที่ / ที่อยู่…"
            className="pl-9"
          />
        </div>
        {tab === "list" ? <DataTableFilterToggle table={table} /> : null}
        <div className="flex rounded-md border border-border bg-card p-0.5">
          <TabBtn active={tab === "list"} onClick={() => setTab("list")} icon={LayoutList}>
            รายการ
          </TabBtn>
          <TabBtn active={tab === "schedule"} onClick={() => setTab("schedule")} icon={CalendarClock}>
            กำหนดการ
          </TabBtn>
        </div>
      </div>

      {limitHit ? (
        <p className="mb-3 text-xs text-muted-foreground">
          {openAlwaysShown
            ? "แสดงงานที่ยังไม่เสร็จทุกงาน ส่วนงานที่เสร็จแล้วแสดงเฉพาะรายการล่าสุด — พิมพ์ค้นหาเพื่อหารายการที่เก่ากว่า"
            : "แสดงเฉพาะรายการล่าสุด — พิมพ์ค้นหาเพื่อหารายการที่เก่ากว่า"}
        </p>
      ) : null}

      <div className="mb-4 flex flex-wrap gap-1">
        <Chip active={statusFilter === "all"} onClick={() => setStatusFilter("all")}>
          ทั้งหมด
        </Chip>
        {WO_STATUSES.map((s) => (
          <Chip
            key={s.value}
            active={statusFilter === s.value}
            onClick={() => setStatusFilter(s.value)}
          >
            {s.label}
          </Chip>
        ))}
      </div>

      {workOrders.length === 0 ? (
        <EmptyState
          icon={Wrench}
          title="ยังไม่มีใบสั่งงาน"
          description="สร้างใบสั่งงานแรกเพื่อมอบหมายงานหน้างานให้ทีมช่าง"
          action={
            <Button onClick={openCreate}>
              <Plus className="h-4 w-4" /> สร้างใบสั่งงาน
            </Button>
          }
        />
      ) : tab === "list" ? (
        <>
          {/* Phones get cards — the full table has too many columns to read on
              a narrow screen, and technicians work from this list on site.
              The pager renders here too: without it a phone could never reach
              past the first page, with nothing saying rows were missing. */}
          <div className="md:hidden">
            <div className="space-y-2">
              {table.rows.map((w) => (
                <ScheduleCard
                  key={w.id}
                  w={w}
                  techName={techName(w.technician_id)}
                  companyName={companyName(w.company_id)}
                />
              ))}
            </div>
            {table.rows.length === 0 ? (
              <p className="rounded-lg border border-border bg-card px-4 py-10 text-center text-sm text-muted-foreground">
                ไม่พบรายการที่ตรงกับตัวกรอง — แก้คำค้นหรือตัวกรองได้เลย
              </p>
            ) : null}
            <DataTablePager table={table} />
          </div>

          <div className="hidden overflow-hidden rounded-lg border border-border bg-card shadow-sm md:block">
            <table className="w-full text-sm">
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
                    onEdit={(e) => openEdit(w, e)}
                    onDelete={(e) => remove(w, e)}
                  />
                ))}
              <DataTableNoMatch table={table} />
            </tbody>
            </table>
          <DataTablePager table={table} />
          </div>
        </>
      ) : (
        <div className="space-y-6">
          {agenda.groups.map(([date, items]) => (
            <div key={date}>
              <h3 className="mb-2 text-sm font-semibold">
                {format(new Date(date), "EEEE", { locale: th })} {fmtDate(date)}
              </h3>
              <div className="space-y-2">
                {items.map((w) => (
                  <ScheduleCard
                    key={w.id}
                    w={w}
                    techName={techName(w.technician_id)}
                    companyName={companyName(w.company_id)}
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
                  <ScheduleCard
                    key={w.id}
                    w={w}
                    techName={techName(w.technician_id)}
                    companyName={companyName(w.company_id)}
                  />
                ))}
              </div>
            </div>
          ) : null}
        </div>
      )}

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
  onEdit,
  onDelete,
}: {
  w: WorkOrder;
  techName?: string;
  companyName?: string;
  onEdit: (e: React.MouseEvent) => void;
  onDelete: (e: React.MouseEvent) => void;
}) {
  const s = statusMeta(w.status);
  const p = priorityMeta(w.priority);
  return (
    <tr className="group border-b border-border last:border-0 hover:bg-muted/30">
      <td className="px-4 py-3">
        <Link href={`/work-orders/${w.id}`} className="block">
          <div className="flex items-center gap-2">
            <span className="font-mono text-xs text-muted-foreground">
              {woCode(w)}
            </span>
            {w.priority !== "normal" && w.priority !== "low" ? (
              <Badge tone={p.tone}>{p.label}</Badge>
            ) : null}
          </div>
          <div className="font-medium hover:text-primary">{w.title}</div>
          {companyName ? (
            <div className="text-xs text-muted-foreground">{companyName}</div>
          ) : null}
        </Link>
      </td>
      <td className="px-4 py-3 text-muted-foreground">
        <div>{typeLabel(w.type)}</div>
        {w.job_class || w.billing ? (
          <div className="mt-1 flex flex-wrap gap-1">
            {w.job_class ? <Badge tone="info">{jobClassLabel(w.job_class)}</Badge> : null}
            {w.billing ? (
              <Badge tone={billingMeta(w.billing)?.tone ?? "muted"}>
                {billingMeta(w.billing)?.label}
              </Badge>
            ) : null}
          </div>
        ) : null}
      </td>
      <td className="px-4 py-3">
        <Badge tone={s.tone}>{s.label}</Badge>
      </td>
      <td className="px-4 py-3 text-muted-foreground">{techName || "—"}</td>
      <td className="px-4 py-3 text-muted-foreground">
        {w.scheduled_start ? fmtDateTime(w.scheduled_start) : "—"}
      </td>
      <td className="px-4 py-3">
        <div className="flex justify-end gap-1 transition-opacity md:opacity-0 md:group-hover:opacity-100">
          <Button variant="ghost" size="icon" onClick={onEdit}>
            <Pencil className="h-4 w-4" />
          </Button>
          <Button variant="ghost" size="icon" onClick={onDelete}>
            <Trash2 className="h-4 w-4 text-destructive" />
          </Button>
        </div>
      </td>
    </tr>
  );
}

function ScheduleCard({
  w,
  techName,
  companyName,
}: {
  w: WorkOrder;
  techName?: string;
  companyName?: string;
}) {
  const s = statusMeta(w.status);
  return (
    <Link
      href={`/work-orders/${w.id}`}
      className="flex items-center gap-3 rounded-lg border border-border bg-card px-4 py-3 shadow-sm transition-shadow hover:shadow-md"
    >
      <div className="w-14 shrink-0 text-center">
        <div className="text-sm font-semibold">
          {w.scheduled_start
            ? fmtTime(w.scheduled_start)
            : "--:--"}
        </div>
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span className="font-mono text-xs text-muted-foreground">
            {woCode(w)}
          </span>
          <Badge tone={s.tone}>{s.label}</Badge>
        </div>
        <div className="truncate font-medium">{w.title}</div>
        <div className="truncate text-xs text-muted-foreground">
          {[typeLabel(w.type), companyName, techName].filter(Boolean).join(" · ")}
        </div>
      </div>
    </Link>
  );
}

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
      onClick={onClick}
      className={cn(
        "inline-flex items-center gap-1.5 rounded px-3 py-1 text-sm font-medium transition-colors",
        active ? "bg-primary text-white" : "text-muted-foreground hover:bg-muted"
      )}
    >
      <Icon className="h-4 w-4" />
      {children}
    </button>
  );
}

function Chip({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      className={cn(
        "rounded-full border px-3 py-1 text-xs font-medium transition-colors",
        active
          ? "border-primary bg-primary text-white"
          : "border-border bg-card text-muted-foreground hover:bg-muted"
      )}
    >
      {children}
    </button>
  );
}
