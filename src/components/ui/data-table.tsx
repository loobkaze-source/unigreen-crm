"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  ChevronsUpDown,
  Filter,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Combobox } from "@/components/ui/combobox";
import { LinkPending } from "@/components/ui/link-pending";

export type SortDir = "asc" | "desc";
export type Sort = {
  key: string;
  dir: SortDir;
  /**
   * Blanks sort last unless this is set. For the one question a blank answers
   * first: "which jobs have no appointment yet".
   */
  blanksFirst?: boolean;
  /**
   * For a date column: what is still to come first, nearest at the top, then
   * what has passed, latest first; blanks last. "Still to come" counts from
   * `soonFrom` (see useDataTable), and `dir` is ignored.
   */
  soonest?: boolean;
} | null;

/**
 * A column definition for a data table. `sortAccessor` enables click-to-sort on
 * the header; `filter` enables a per-column filter control in the (toggleable)
 * filter row, and in <DataTableCardFilters> above the cards. A column with
 * neither is shown but not sortable/filterable (e.g. an actions column — give
 * it `header: ""`).
 */
export type ColumnDef<T> = {
  key: string;
  header: string;
  /** Extra classes for this column's header/filter cells (e.g. "text-right"). */
  className?: string;
  /** Value used for sorting. Return a number for numeric/date sort, else string. */
  sortAccessor?: (row: T) => string | number | null | undefined;
  filter?:
    | {
        kind: "text";
        accessor: (row: T) => string | null | undefined;
      }
    | {
        kind: "select";
        /** String value(s) to match against the chosen option. */
        accessor: (row: T) => string | (string | null)[] | null | undefined;
        /** Explicit options; if omitted, distinct values are derived from the data. */
        options?: { value: string; label: string }[];
      };
};

export type DataTable<T> = {
  /** The current page of rows — what the caller renders. */
  rows: T[];
  /** Every row that passed the filters, across all pages. */
  matched: T[];
  columns: ColumnDef<T>[];
  sort: Sort;
  toggleSort: (key: string) => void;
  /** Sets the sort outright — what a sort picker needs, where a header toggles. */
  setSort: (sort: Sort) => void;
  filters: Record<string, string>;
  setFilter: (key: string, value: string) => void;
  clearFilters: () => void;
  /** The table's filter row is open. */
  showFilters: boolean;
  /** The block that stands in for that row above the cards is open. */
  showCardFilters: boolean;
  setShowFilters: (v: boolean) => void;
  activeFilterCount: number;
  page: number;
  pageSize: number;
  /** The sizes this table's pager offers, smallest first. */
  pageSizes: number[];
  pageCount: number;
  setPage: (p: number) => void;
  setPageSize: (n: number) => void;
};

/**
 * Offered in the pager, and the first of them is what the table opens at:
 * enough to scroll, far short of what stalls a tab. 500 is about where laying
 * out the rows starts to drag. A table whose rows are worth reading a few at a
 * time passes its own sizes to useDataTable.
 */
const PAGE_SIZES = [50, 100, 500];
/** Above this many options, a column filter is typed into rather than scrolled. */
const SEARCHABLE_FROM = 12;

/**
 * Client-side sort + per-column filter over an in-memory row array. Body
 * rendering stays with the caller; this only processes the rows and drives the
 * shared header/toolbar components below.
 *
 * `rows` is the page to render, not everything that matched — a table asked to
 * lay out several thousand rows at once locks the tab up for seconds. Use
 * `matched` for counts, and render <DataTablePager> to move between pages.
 */
export function useDataTable<T>(
  rows: T[],
  columns: ColumnDef<T>[],
  opts?: {
    initialSort?: NonNullable<Sort>;
    pageSizes?: number[];
    /**
     * Where a `soonest` sort divides coming from past, as epoch ms. Null (the
     * server render, before the browser knows the time) sorts it as plain
     * ascending until it arrives.
     */
    soonFrom?: number | null;
  }
): DataTable<T> {
  const pageSizes = opts?.pageSizes?.length ? opts.pageSizes : PAGE_SIZES;
  const [sort, setSort] = useState<Sort>(opts?.initialSort ?? null);
  const [filters, setFilters] = useState<Record<string, string>>({});
  // Open from the start. The filters are the first thing anyone reaches for
  // on a list of ninety contracts or two and a half thousand sites, and ones
  // that have to be switched on first are ones that get asked about. The
  // toggle stays, for folding them away on a list that does not need them.
  // That is the table's row, which costs one line of a wide screen. Above the
  // cards the same filters are a block as tall as half a phone, so there they
  // start folded and the list itself is what the first screen shows. Hence
  // null until the toggle is first pressed: each shape at its own default,
  // and after that one switch for both.
  const [filtersOpen, setFiltersOpen] = useState<boolean | null>(null);
  const showFilters = filtersOpen !== false;
  const showCardFilters = filtersOpen === true;
  const [page, setPage] = useState(1);
  const [pageSize, setSize] = useState(pageSizes[0]);

  // When the incoming row set itself changes size (a search narrowed it, the
  // search was cleared), start from page 1 — otherwise clearing a query would
  // silently drop the reader back on page 7 of the unfiltered list.
  const [prevRowCount, setPrevRowCount] = useState(rows.length);
  if (prevRowCount !== rows.length) {
    setPrevRowCount(rows.length);
    setPage(1);
  }

  const colByKey = useMemo(
    () => new Map(columns.map((c) => [c.key, c])),
    [columns]
  );

  const processed = useMemo(() => {
    let out = rows;

    for (const [key, val] of Object.entries(filters)) {
      if (!val) continue;
      const col = colByKey.get(key);
      if (!col?.filter) continue;
      if (col.filter.kind === "text") {
        const acc = col.filter.accessor;
        const q = val.toLowerCase();
        out = out.filter((r) => (acc(r) ?? "").toString().toLowerCase().includes(q));
      } else {
        const acc = col.filter.accessor;
        out = out.filter((r) => {
          const v = acc(r);
          if (Array.isArray(v)) return v.some((x) => (x ?? "") === val);
          return (v ?? "") === val;
        });
      }
    }

    const soonFrom = opts?.soonFrom ?? null;
    if (sort?.soonest && soonFrom !== null) {
      const acc = colByKey.get(sort.key)?.sortAccessor;
      if (acc) {
        const when = (r: T) => {
          const v = acc(r);
          const t = typeof v === "number" ? v : v ? Date.parse(v) : NaN;
          return Number.isNaN(t) ? null : t;
        };
        out = [...out].sort((a, b) => {
          const at = when(a);
          const bt = when(b);
          if (at === null || bt === null) return at === bt ? 0 : at === null ? 1 : -1;
          const aSoon = at >= soonFrom;
          const bSoon = bt >= soonFrom;
          if (aSoon !== bSoon) return aSoon ? -1 : 1;
          return aSoon ? at - bt : bt - at;
        });
      }
    } else if (sort) {
      const col = colByKey.get(sort.key);
      if (col?.sortAccessor) {
        const acc = col.sortAccessor;
        // Blanks go to one end whichever way the rest is ordered: last, unless
        // the sort asks for them first.
        const blank = sort.blanksFirst ? -1 : 1;
        out = [...out].sort((a, b) => {
          const av = acc(a);
          const bv = acc(b);
          const aEmpty = av == null || av === "";
          const bEmpty = bv == null || bv === "";
          if (aEmpty && bEmpty) return 0;
          if (aEmpty) return blank;
          if (bEmpty) return -blank;
          let cmp: number;
          if (typeof av === "number" && typeof bv === "number") cmp = av - bv;
          else cmp = av.toString().localeCompare(bv.toString(), "th");
          return sort.dir === "asc" ? cmp : -cmp;
        });
      }
    }

    return out;
  }, [rows, filters, sort, colByKey, opts?.soonFrom]);

  const pageCount = Math.max(1, Math.ceil(processed.length / pageSize));
  // Narrowing a filter can strand the reader on a page past the end.
  const current = Math.min(page, pageCount);
  const paged = useMemo(
    () => processed.slice((current - 1) * pageSize, current * pageSize),
    [processed, current, pageSize]
  );

  function toggleSort(key: string) {
    setPage(1);
    setSort((prev) => {
      if (!prev || prev.key !== key) return { key, dir: "asc" };
      if (prev.dir === "asc") return { key, dir: "desc" };
      return null; // third click clears the sort
    });
  }
  function chooseSort(next: Sort) {
    setPage(1);
    setSort(next);
  }
  function setFilter(key: string, value: string) {
    setPage(1);
    setFilters((f) => ({ ...f, [key]: value }));
  }
  function clearFilters() {
    setPage(1);
    setFilters({});
  }
  const activeFilterCount = Object.values(filters).filter(Boolean).length;

  return {
    rows: paged,
    matched: processed,
    columns,
    sort,
    toggleSort,
    setSort: chooseSort,
    filters,
    setFilter,
    clearFilters,
    showFilters,
    showCardFilters,
    setShowFilters: setFiltersOpen,
    activeFilterCount,
    page: current,
    pageSize,
    pageSizes,
    pageCount,
    setPage,
    setPageSize: (n: number) => {
      setSize(n);
      setPage(1);
    },
  };
}

/**
 * Page controls. Hidden only while the table is shorter than the smallest page
 * size, so short tables look exactly as they did before — but once shown it
 * stays shown, because choosing 500 rows on a 300-row table would otherwise
 * take the control that did it off the screen.
 */
export function DataTablePager<T>({
  table,
  className,
}: {
  table: DataTable<T>;
  className?: string;
}) {
  if (table.matched.length <= table.pageSizes[0]) return null;
  const onlyPage = table.pageCount <= 1;
  const first = (table.page - 1) * table.pageSize + 1;
  const last = Math.min(table.page * table.pageSize, table.matched.length);

  function go(page: number, from: Element) {
    table.setPage(page);
    backToListTop(from);
  }

  return (
    <div
      data-pager
      className={cn(
        "flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-t border-border px-4 py-3 text-sm",
        className
      )}
    >
      <div className="flex flex-wrap items-center gap-2 text-muted-foreground">
        <span className="whitespace-nowrap tabular-nums">
          {first.toLocaleString("th-TH")}–{last.toLocaleString("th-TH")} จาก{" "}
          {table.matched.length.toLocaleString("th-TH")} รายการ
        </span>
        <label className="flex items-center gap-1.5">
          <span className="sr-only">จำนวนแถวต่อหน้า</span>
          <select
            value={table.pageSize}
            onChange={(e) => {
              table.setPageSize(Number(e.target.value));
              backToListTop(e.currentTarget);
            }}
            className="h-8 rounded-md border border-input bg-card px-1.5 text-xs shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:h-(--control-h) pointer-coarse:px-2"
          >
            {table.pageSizes.map((n) => (
              <option key={n} value={n}>
                {n} แถว/หน้า
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className={cn("flex items-center gap-1 pointer-coarse:gap-2", onlyPage && "hidden")}>
        <PagerButton onClick={(el) => go(1, el)} disabled={table.page === 1} label="หน้าแรก">
          <ChevronsLeft className="h-4 w-4" />
        </PagerButton>
        <PagerButton
          onClick={(el) => go(table.page - 1, el)}
          disabled={table.page === 1}
          label="ก่อนหน้า"
        >
          <ChevronLeft className="h-4 w-4" />
        </PagerButton>
        <span className="whitespace-nowrap px-2 tabular-nums text-muted-foreground">
          {table.page} / {table.pageCount}
        </span>
        <PagerButton
          onClick={(el) => go(table.page + 1, el)}
          disabled={table.page === table.pageCount}
          label="ถัดไป"
        >
          <ChevronRight className="h-4 w-4" />
        </PagerButton>
        <PagerButton
          onClick={(el) => go(table.pageCount, el)}
          disabled={table.page === table.pageCount}
          label="หน้าสุดท้าย"
        >
          <ChevronsRight className="h-4 w-4" />
        </PagerButton>
      </div>
    </div>
  );
}

/**
 * The pager sits under fifty rows, so the page it brings in would otherwise
 * be read from the bottom up. Once the new rows are in, this puts the top of
 * the list back on screen — only when it has gone off the top, so a short
 * table whose head is still showing does not jump.
 *
 * The top is the frame around the table (`data-table-top`), or for the card
 * view the grid the cards footer sits in; a pager placed by hand falls back to
 * whatever holds it. "Off the top" is measured against the element's own
 * scroll margin, which is what keeps it clear of the sticky top bar.
 */
function backToListTop(from: Element) {
  requestAnimationFrame(() => {
    const top =
      from.closest<HTMLElement>("[data-table-top]") ??
      from.closest("[data-list-footer]")?.parentElement ??
      from.closest("[data-pager]")?.parentElement;
    if (!top) return;
    const margin = parseFloat(getComputedStyle(top).scrollMarginTop) || 0;
    if (top.getBoundingClientRect().top < margin) top.scrollIntoView({ block: "start" });
  });
}

function PagerButton({
  onClick,
  disabled,
  label,
  children,
}: {
  onClick: (el: Element) => void;
  disabled: boolean;
  label: string;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={(e) => onClick(e.currentTarget)}
      disabled={disabled}
      aria-label={label}
      title={label}
      className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground active:bg-muted/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-40 pointer-coarse:h-(--control-h) pointer-coarse:w-(--control-h)"
    >
      {children}
    </button>
  );
}

/**
 * The box a table lives in: the card, a sideways scroller, the <table> and the
 * pager. Children are the <DataTableHead> and the <tbody>.
 *
 * A table wider than the page is scrolled, never cut — the last column is the
 * edit and delete buttons. The scroller is inside the card and the pager is
 * outside the scroller, so the pager stays put while the columns move. The
 * minimum width is what makes it scroll: without one an auto-layout table
 * squeezes down to a Thai word per line first. A table with many columns
 * passes its own (`tableClassName="min-w-[58rem]"`); print drops it.
 */
export function DataTableFrame<T>({
  table,
  className,
  tableClassName,
  children,
}: {
  table: DataTable<T>;
  className?: string;
  tableClassName?: string;
  children: React.ReactNode;
}) {
  return (
    <div
      data-table-top
      // The scroll margin is the air above the table when a page change brings
      // its top back into view. The sticky top bar is not counted here: the
      // root layout's scroll-padding already stops short of it.
      className={cn(
        "scroll-mt-4 overflow-hidden rounded-lg border border-border bg-card shadow-sm",
        className
      )}
    >
      <div className="overflow-x-auto overscroll-x-contain print:overflow-visible">
        <table className={cn("w-full min-w-[40rem] text-sm print:min-w-0", tableClassName)}>
          {children}
        </table>
      </div>
      <DataTablePager table={table} />
    </div>
  );
}

/*
 * One list, two shapes: cards where the list is narrow or under a thumb, the
 * table otherwise. The page renders both and these classes show one of them —
 * the table from a 56rem container up, or for a mouse from 768px; cards in
 * every other case. They need an `@container` ancestor (around the toolbar
 * and the list, never around a Modal).
 *
 * On paper it is always the table. A sheet of A4 is about as wide as the
 * widths these rules turn on, so left to them the printout would be cards or
 * a table by the margins chosen in the print dialog.
 *
 * Written out in full, not composed: Tailwind only finds class names it can
 * read as whole strings.
 */

/** The grid of <ListCard>s. Its scroll margin is the same as the frame's. */
export const listCardsClass =
  "grid scroll-mt-4 grid-cols-1 gap-2 @2xl:grid-cols-2 @4xl:hidden md:pointer-fine:hidden print:hidden";
/** For the <DataTableFrame>. */
export const listTableClass = "hidden @4xl:block md:pointer-fine:block print:block";
/** For a wrapper around what only makes sense with the table. */
export const listTableOnlyClass = "hidden @4xl:block md:pointer-fine:block print:block";
/** For what only makes sense with the cards (the sort picker, the filter block). */
export const listCardsOnlyClass = "@4xl:hidden md:pointer-fine:hidden print:hidden";

/**
 * The standard card of a list's card view.
 *
 * With `href` the body is a link, with only `onClick` a button, and either way
 * the whole card answers the tap: the body's ::after is stretched over it.
 * `actions` (edit / delete) sit beside the body and above that layer, never
 * inside the link — a button inside a link is two targets in one. So
 * `badges`, `meta`, `footer` and `leading` must hold nothing tappable.
 */
export function ListCard({
  href,
  onClick,
  code,
  title,
  badges,
  meta,
  footer,
  actions,
  leading,
  className,
}: {
  href?: string;
  onClick?: () => void;
  /** The record's number — mono, small, one line. */
  code?: React.ReactNode;
  /** Up to two lines. */
  title: React.ReactNode;
  /** <Badge>s; they wrap. */
  badges?: React.ReactNode;
  /** Secondary lines, small and muted: each child element is one line. */
  meta?: React.ReactNode;
  /** A last line under the rest (a date, an amount). */
  footer?: React.ReactNode;
  /** Edit / delete buttons, at the right. Rendered outside the link. */
  actions?: React.ReactNode;
  /** Ahead of the text: an avatar, or the time of an appointment. */
  leading?: React.ReactNode;
  className?: string;
}) {
  const tappable = href !== undefined || onClick !== undefined;
  const bodyClass = cn(
    "flex min-h-11 min-w-0 flex-1 items-start gap-3 py-3 pl-4 text-left",
    actions ? "pr-1" : "pr-4",
    tappable &&
      "after:absolute after:inset-0 after:rounded-lg focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-ring"
  );
  // Spans throughout, so the same markup is valid inside a link and a button.
  const text = (
    <>
      {leading ? <span className="block shrink-0">{leading}</span> : null}
      <span className="block min-w-0 flex-1 space-y-1">
        {code ? (
          <span className="block truncate font-mono text-xs text-muted-foreground">{code}</span>
        ) : null}
        <span className="line-clamp-2 break-words text-sm font-medium text-foreground">
          {title}
        </span>
        {/* A badge never breaks its label, so one holding long free text is
            held to the card's width and cut there: left alone it would hang
            out of the card and set a phone scrolling sideways. */}
        {badges ? (
          <span className="flex flex-wrap items-center gap-1 *:max-w-full *:overflow-hidden">
            {badges}
          </span>
        ) : null}
        {/* A column, so each child is a line whatever tag it came in — and a
            line that is itself a flex row (icon + text) stays one. */}
        {meta ? (
          <span className="flex min-w-0 flex-col gap-0.5 break-words text-xs text-muted-foreground">
            {meta}
          </span>
        ) : null}
        {footer ? (
          <span className="block break-words text-xs text-muted-foreground">{footer}</span>
        ) : null}
      </span>
    </>
  );

  return (
    <div
      className={cn(
        "group relative flex items-stretch rounded-lg border border-border bg-card shadow-sm transition-colors",
        // Tinted from the card, by what the body is doing: hovering an edit
        // button should not light up the whole card. The tints replace
        // bg-card, so they are opaque or mixed with it: a translucent muted
        // would show the page through, which at night is the card's own colour.
        tappable &&
          "has-[[data-card-body]:active]:bg-muted can-hover:has-[[data-card-body]:hover:not(:active)]:bg-[color-mix(in_oklab,var(--muted)_50%,var(--card))]",
        className
      )}
    >
      {href !== undefined ? (
        <Link href={href} onClick={onClick} data-card-body className={bodyClass}>
          {text}
          {/* What answers the tap while the route loads. Without actions the
              resting state is a chevron: this card goes somewhere. With them
              the spinner takes a corner, out of the flow, so the title does
              not re-wrap under the thumb when it appears. */}
          {actions ? (
            <span className="pointer-events-none absolute bottom-2 right-3 flex text-muted-foreground">
              <LinkPending>{null}</LinkPending>
            </span>
          ) : (
            <span className="flex shrink-0 self-center text-muted-foreground">
              <LinkPending>
                <ChevronRight className="h-4 w-4" />
              </LinkPending>
            </span>
          )}
        </Link>
      ) : onClick ? (
        <button type="button" onClick={onClick} data-card-body className={bodyClass}>
          {text}
        </button>
      ) : (
        <div className={bodyClass}>{text}</div>
      )}
      {actions ? (
        <div className="relative z-[1] flex shrink-0 items-start gap-0.5 py-1.5 pr-1.5">
          {actions}
        </div>
      ) : null}
    </div>
  );
}

/**
 * The end of the card view: the "nothing matched" line, and the pager.
 * Goes last inside the cards grid, where it takes the full row.
 *
 * When a column filter is what emptied the list, the way out is offered here
 * too: the filters may be folded away, or have been set while the table was
 * showing, and the empty box is where the reader is looking.
 */
export function DataTableCardsFooter<T>({
  table,
  children,
}: {
  table: DataTable<T>;
  /** Replaces the default "nothing matched" wording. */
  children?: React.ReactNode;
}) {
  const empty = table.rows.length === 0;
  if (!empty && table.matched.length <= table.pageSizes[0]) return null;
  return (
    <div data-list-footer className="col-span-full">
      {empty ? (
        <div className="rounded-lg border border-dashed border-border bg-card/50 px-4 py-10 text-center text-sm text-muted-foreground">
          <p>{children ?? "ไม่พบรายการที่ตรงกับตัวกรอง — แก้คำค้นหรือตัวกรองด้านบนได้เลย"}</p>
          {table.activeFilterCount ? (
            <button
              type="button"
              onClick={table.clearFilters}
              className="mt-3 inline-flex h-(--control-h) items-center gap-1.5 rounded-md border border-border bg-card px-3 text-sm font-medium text-foreground transition-colors hover:bg-muted active:bg-muted/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <X className="h-4 w-4" /> ล้างตัวกรองคอลัมน์
            </button>
          ) : null}
        </div>
      ) : null}
      <DataTablePager table={table} className="border-t-0 px-0 pb-0" />
    </div>
  );
}

/**
 * The column filters for the card view, which has no header row to hold them:
 * the same controls over the same filter state as the table's row, so a
 * filter set here is still set, and shown, when a tablet is turned on its
 * side and the table takes over. Opened and closed by <DataTableFilterToggle>,
 * as that row is. Goes just before the cards; shows only while they do
 * (`listCardsOnlyClass`).
 *
 * `sourceRows` is what <DataTableHead> is given: the unfiltered rows a select
 * derives its options from. `always` is for a view that is cards on every
 * screen, with no table to hand the filters over to.
 */
export function DataTableCardFilters<T>({
  table,
  sourceRows,
  always = false,
  className,
}: {
  table: DataTable<T>;
  sourceRows: T[];
  always?: boolean;
  className?: string;
}) {
  const columns = table.columns.filter((c) => c.filter);
  if (!table.showCardFilters || columns.length === 0) return null;
  return (
    <div
      role="group"
      aria-label="ตัวกรองคอลัมน์"
      className={cn(
        "mb-3 rounded-lg border border-border bg-card p-3 shadow-sm print:hidden",
        !always && "@4xl:hidden md:pointer-fine:hidden",
        className
      )}
    >
      {/* Two to a row on a phone, where a field is still wide enough to read
          what was typed into it. A column's own width class is for its
          header cell and is left out here. */}
      <div className="grid grid-cols-2 gap-x-2 gap-y-2.5 @2xl:grid-cols-3 @4xl:grid-cols-4">
        {columns.map((col) => (
          <div key={col.key} className="min-w-0">
            {/* For the eye: each control carries the same name itself. */}
            <span
              aria-hidden
              className="mb-1 block truncate text-xs font-medium text-muted-foreground"
            >
              {col.header || "กรอง"}
            </span>
            <ColumnFilter
              roomy
              col={col}
              value={table.filters[col.key] ?? ""}
              onChange={(v) => table.setFilter(col.key, v)}
              sourceRows={sourceRows}
            />
          </div>
        ))}
      </div>
      {/* Always there, switched off while nothing is set: a button that came
          and went with the first keystroke would move the cards under it. */}
      <div className="mt-2 flex items-center justify-between gap-2">
        <span className="min-w-0 truncate text-xs tabular-nums text-muted-foreground">
          พบ {table.matched.length.toLocaleString("th-TH")} รายการ
        </span>
        <button
          type="button"
          onClick={table.clearFilters}
          disabled={!table.activeFilterCount}
          className="inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md border border-border bg-card px-2.5 text-xs font-medium text-foreground transition-colors hover:bg-muted active:bg-muted/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-40 pointer-coarse:h-(--control-h) pointer-coarse:px-3 pointer-coarse:text-sm"
        >
          <X className="h-3.5 w-3.5" /> ล้างตัวกรอง
        </button>
      </div>
    </div>
  );
}

/**
 * Sorting for the card view, which has no header to click: every sortable
 * column, both ways. Shows only while the cards do (`listCardsOnlyClass`).
 *
 * `options` are extra choices listed first — a sort a header cannot express,
 * such as blanks first.
 */
export function DataTableSortSelect<T>({
  table,
  options,
  className,
}: {
  table: DataTable<T>;
  options?: { label: string; sort: NonNullable<Sort> }[];
  className?: string;
}) {
  const choices: { label: string; sort: Sort }[] = [
    { label: "ลำดับเดิม", sort: null },
    ...(options ?? []),
    ...table.columns
      .filter((c) => c.sortAccessor && c.header)
      .flatMap((c) => [
        { label: `${c.header} ↑`, sort: { key: c.key, dir: "asc" as const } },
        { label: `${c.header} ↓`, sort: { key: c.key, dir: "desc" as const } },
      ]),
  ];
  if (choices.length === 1) return null;

  const { sort } = table;
  const chosen = choices.findIndex((c) =>
    sort === null || c.sort === null
      ? sort === c.sort
      : c.sort.key === sort.key &&
        (c.sort.dir === sort.dir || !!sort.soonest) &&
        !!c.sort.blanksFirst === !!sort.blanksFirst &&
        !!c.sort.soonest === !!sort.soonest
  );

  return (
    <label
      // Held to a little over half its row: a picker as wide as its longest
      // column name would send the filter button, once that carries a count
      // and ล้าง, down to a line of its own on a phone.
      className={cn(
        "relative inline-flex min-w-0 max-w-[55%] items-center @4xl:hidden md:pointer-fine:hidden print:hidden",
        className
      )}
    >
      <span className="sr-only">เรียงตาม</span>
      <ArrowUpDown className="pointer-events-none absolute left-2.5 h-4 w-4 text-muted-foreground" />
      <select
        value={Math.max(chosen, 0)}
        onChange={(e) => table.setSort(choices[Number(e.target.value)].sort)}
        title="เรียงตาม"
        className="h-(--control-h) min-w-0 max-w-full rounded-md border border-input bg-card pl-8 pr-2 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {choices.map((c, i) => (
          <option key={i} value={i}>
            {c.label}
          </option>
        ))}
      </select>
    </label>
  );
}

/**
 * Renders the full <thead>: a sortable header row plus a toggleable filter row.
 * The caller keeps rendering its own bespoke <tbody> over `table.rows`.
 * `sourceRows` is the unfiltered data used to derive select options.
 */
export function DataTableHead<T>({
  table,
  sourceRows,
  headClassName,
  leading,
}: {
  table: DataTable<T>;
  sourceRows: T[];
  headClassName?: string;
  /** An extra leading <th> (e.g. a select-all checkbox column) rendered first. */
  leading?: React.ReactNode;
}) {
  const { columns, sort, toggleSort, filters, setFilter, showFilters } = table;

  return (
    // Marked so the filter toggle can tell whether this row is on screen.
    <thead data-filter-head>
      <tr
        className={cn(
          "border-b border-border bg-muted/40 text-left text-xs text-muted-foreground",
          headClassName
        )}
      >
        {leading}
        {columns.map((col) => {
          const sortable = !!col.sortAccessor;
          const active = sort?.key === col.key;
          return (
            <th
              key={col.key}
              aria-sort={
                sortable
                  ? active
                    ? sort!.dir === "asc"
                      ? "ascending"
                      : "descending"
                    : "none"
                  : undefined
              }
              className={cn(
                "whitespace-nowrap px-4 py-3 font-medium pointer-coarse:py-3.5",
                sortable && "relative",
                col.className
              )}
            >
              {sortable ? (
                <button
                  type="button"
                  onClick={() => toggleSort(col.key)}
                  // The ::after is stretched over the header cell, so the
                  // whole cell sorts — not just the 16px line of the label —
                  // while the label keeps the cell's own alignment.
                  className={cn(
                    "inline-flex items-center gap-1 hover:text-foreground active:text-foreground after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-ring",
                    active && "text-foreground"
                  )}
                >
                  {col.header}
                  {active ? (
                    sort!.dir === "asc" ? (
                      <ArrowUp className="h-3.5 w-3.5" />
                    ) : (
                      <ArrowDown className="h-3.5 w-3.5" />
                    )
                  ) : (
                    <ChevronsUpDown className="h-3.5 w-3.5 opacity-40" />
                  )}
                </button>
              ) : (
                col.header
              )}
            </th>
          );
        })}
      </tr>

      {showFilters ? (
        <tr className="border-b border-border bg-card">
          {leading ? <th aria-hidden /> : null}
          {columns.map((col) => (
            <th key={col.key} className={cn("px-3 py-2", col.className)}>
              {col.filter ? (
                <ColumnFilter
                  col={col}
                  value={filters[col.key] ?? ""}
                  onChange={(v) => setFilter(col.key, v)}
                  sourceRows={sourceRows}
                />
              ) : null}
            </th>
          ))}
        </tr>
      ) : null}
    </thead>
  );
}

/**
 * The "nothing matched" line, rendered as a row inside the table rather than in
 * place of it.
 *
 * A filter that empties the list used to take the whole table with it, and the
 * filter row lives in that table's header — so the box holding the word that
 * matched nothing disappeared along with the rows, and the way back was the
 * toolbar's clear button rather than the backspace the reader's finger was
 * already on. The table stays; only the rows are missing.
 */
export function DataTableNoMatch<T>({
  table,
  extraColumns,
  children,
}: {
  table: DataTable<T>;
  /** Columns the table has beyond `table.columns` — DataTableHead's `leading`. */
  extraColumns?: number;
  children?: React.ReactNode;
}) {
  if (table.rows.length > 0) return null;
  return (
    <tr>
      <td
        colSpan={table.columns.length + (extraColumns ?? 0)}
        className="px-4 py-12 text-sm text-muted-foreground"
      >
        {/* Centred on what is on screen, not on the table: in a table wider
            than a phone the middle of the cell is off to the right. The box
            is at most a screen wide and sticks to the scroller's left edge;
            where the table fits, 100% is the smaller and it is the cell. */}
        <div className="sticky left-4 w-[min(100%,calc(100vw-4rem))] text-center">
          {children ?? "ไม่พบรายการที่ตรงกับตัวกรอง — แก้คำค้นหรือตัวกรองด้านบนได้เลย"}
        </div>
      </td>
    </tr>
  );
}

function ColumnFilter<T>({
  col,
  value,
  onChange,
  sourceRows,
  roomy = false,
}: {
  col: ColumnDef<T>;
  value: string;
  onChange: (v: string) => void;
  sourceRows: T[];
  /** A full-height field for every pointer: the block above the cards. */
  roomy?: boolean;
}) {
  // Compact for a mouse — the row sits in a table header. Under a thumb each
  // control is a full-height field (and globals.css makes its text 16px, so
  // iOS does not zoom on focus); the minimum width keeps a narrow column's
  // filter wide enough to read what was typed into it.
  //
  // Above the cards there is no header to stay small for, and a mouse gets
  // the cards too, in a narrow window: there the field is full height for
  // everyone, and its grid cell gives it its width.
  const base = roomy
    ? "h-(--control-h) w-full min-w-0 rounded-md border border-input bg-background px-2.5 text-sm font-normal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    : "h-[26px] w-full rounded-md border border-border bg-background px-2 text-xs font-normal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:h-(--control-h) pointer-coarse:min-w-[5.5rem] pointer-coarse:px-2.5";
  const label = col.header ? `กรอง ${col.header}` : "กรอง";

  // Memoized: deriving distinct values walks every source row (with Thai
  // collation on the sort), and this used to re-run for every select column
  // on every keystroke in a neighbouring text filter.
  const filter = col.filter;
  const options = useMemo(() => {
    if (!filter || filter.kind !== "select") return [];
    if (filter.options) return filter.options;
    const acc = filter.accessor;
    const set = new Set<string>();
    for (const r of sourceRows) {
      const v = acc(r);
      if (Array.isArray(v)) v.forEach((x) => x && set.add(x));
      else if (v) set.add(v);
    }
    return [...set].sort((a, b) => a.localeCompare(b, "th")).map((v) => ({
      value: v,
      label: v,
    }));
  }, [filter, sourceRows]);

  if (!filter) return null;

  if (filter.kind === "text") {
    return (
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder="กรอง…"
        aria-label={label}
        enterKeyHint="search"
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        className={base}
      />
    );
  }

  // A column like "นิติบุคคล" derives one option per distinct value, which on
  // this data is hundreds — scrolling a native dropdown to find one is the same
  // problem the form pickers had. Short lists stay native, where a search box
  // over four statuses would only be in the way.
  if (options.length > SEARCHABLE_FROM) {
    return (
      <Combobox
        compact
        value={value}
        onChange={onChange}
        placeholder="ทั้งหมด"
        aria-label={label}
        options={options}
        // The picker's own compact height is a mouse's; under a thumb its
        // trigger is as tall as the fields either side of it. Still the
        // compact picker above the cards, for its list: drawn on <body>, it
        // cannot be cut off by, or fixed to, anything it sits inside.
        className={
          roomy
            ? "min-w-0 [&>button:first-child]:h-(--control-h) [&>button:first-child]:border-input [&>button:first-child]:text-sm"
            : // max-w: a long name picked (a company) is cut short with "…"
              // rather than widening its whole column to fit the label.
              "max-w-48 pointer-coarse:min-w-[5.5rem] pointer-coarse:[&>button:first-child]:h-(--control-h)"
        }
      />
    );
  }

  return (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value)}
      aria-label={label}
      className={base}
    >
      <option value="">ทั้งหมด</option>
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

/**
 * A compact toolbar button that opens and closes the column filters — the
 * table's filter row, and <DataTableCardFilters> where the list is showing
 * cards — and says how many are set, with a one-click clear. It belongs to
 * both shapes of a list, so it is never hidden with one of them. Place it
 * next to the page's existing search box.
 */
export function DataTableFilterToggle<T>({
  table,
  cardsOnly = false,
  tableOnly = false,
  className,
}: {
  table: DataTable<T>;
  /** The view is cards on every screen: what `always` is to the card filters. */
  cardsOnly?: boolean;
  /** The view is the table on every screen, with no cards to turn into. */
  tableOnly?: boolean;
  /** For the toolbar's layout: where the button sits in its row. */
  className?: string;
}) {
  const { showFilters, showCardFilters, setShowFilters, activeFilterCount, clearFilters } = table;
  // Not pressed yet: the table's row is open and the cards' block is folded.
  const untouched = showFilters !== showCardFilters;
  // Where the page says which shape it always is, the answer is known without
  // looking; otherwise not until the press (see toggle).
  const openBeforePress = tableOnly ? true : cardsOnly ? false : undefined;

  // The first press opens the filters where they are folded and folds them
  // where they are open, and which of the two is on screen is the stylesheet's
  // decision (container width, pointer). So it is read off the page at the
  // moment of the press: a filter row that is laid out means the table.
  function toggle(e: React.MouseEvent<HTMLButtonElement>) {
    let open = showCardFilters;
    if (untouched && tableOnly) open = showFilters;
    else if (untouched && !cardsOnly) {
      const scope = e.currentTarget.closest('[class~="@container"]') ?? document;
      const heads = scope.querySelectorAll("thead[data-filter-head]");
      if (Array.from(heads).some((h) => h.getClientRects().length > 0)) open = showFilters;
    }
    setShowFilters(!open);
  }

  return (
    <div className={cn("inline-flex shrink-0 items-center gap-1", className)}>
      <button
        type="button"
        onClick={toggle}
        // Left unsaid until pressed: before that the answer differs by view.
        aria-expanded={untouched ? openBeforePress : showFilters}
        // Named here because below `sm` the words are hidden: icon and count
        // alone leave the search box the rest of a phone's row.
        aria-label={
          activeFilterCount ? `ตัวกรองคอลัมน์ (${activeFilterCount})` : "ตัวกรองคอลัมน์"
        }
        title="ตัวกรองคอลัมน์"
        className={cn(
          "inline-flex h-(--control-h) items-center gap-1.5 whitespace-nowrap rounded-md border px-3 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
          showCardFilters || activeFilterCount || (untouched && tableOnly)
            ? "border-primary bg-accent text-accent-foreground active:opacity-90"
            : "border-border bg-card text-muted-foreground hover:bg-muted hover:text-foreground active:bg-muted/70",
          // Not pressed yet, and the table is what shows: its row is open, so
          // the button reads as on. The same two conditions as listTableClass.
          untouched &&
            openBeforePress === undefined &&
            !activeFilterCount &&
            "@4xl:border-primary @4xl:bg-accent @4xl:text-accent-foreground @4xl:hover:bg-accent @4xl:hover:text-accent-foreground md:pointer-fine:border-primary md:pointer-fine:bg-accent md:pointer-fine:text-accent-foreground md:pointer-fine:hover:bg-accent md:pointer-fine:hover:text-accent-foreground"
        )}
      >
        <Filter className="h-4 w-4" />
        <span className="hidden sm:inline">ตัวกรองคอลัมน์</span>
        {activeFilterCount ? (
          <span className="rounded-full bg-primary px-1.5 text-xs tabular-nums text-primary-foreground">
            {activeFilterCount}
          </span>
        ) : null}
      </button>
      {activeFilterCount ? (
        <button
          type="button"
          onClick={clearFilters}
          className="inline-flex h-(--control-h) items-center gap-1 whitespace-nowrap rounded-md px-2 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground active:bg-muted/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          title="ล้างตัวกรองคอลัมน์"
        >
          <X className="h-3.5 w-3.5" /> ล้าง
        </button>
      ) : null}
    </div>
  );
}
