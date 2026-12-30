"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import {
  addDays,
  addMonths,
  addWeeks,
  eachDayOfInterval,
  endOfMonth,
  endOfWeek,
  format,
  isSameDay,
  isSameMonth,
  startOfMonth,
  startOfWeek,
} from "date-fns";
import { th } from "date-fns/locale";
import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import { siteParts } from "@/lib/site-name";
import { cn } from "@/lib/utils";
import { SiteName } from "@/components/app/site-name";
import { fmtDate } from "@/lib/format";
import { textOn } from "@/lib/technician-colors";
import { useStoredChoice } from "@/lib/use-stored-choice";

/** One thing that happens on one day, whatever kind of thing it is. */
export type CalendarItem = {
  id: string;
  /** YYYY-MM-DD. */
  date: string;
  /** Where tapping it goes; none for something with no page (a holiday). */
  href?: string;
  label: string;
  /** Shorter text for the day cell (e.g. just the job number); the label
   *  still shows in the tooltip and in the day's list underneath. */
  chip?: string;
  /** People to show in the day cell as name tags, each on their own colour.
   *  With these the cell shows the tags (after `chip`, if any, as a prefix)
   *  and the tone moves to a stripe down the left edge. */
  people?: { id: string; name: string; color: string }[];
  sub?: string;
  /** The site's stored name; it goes under `sub`, its GSD ID above it. */
  site?: string;
  tone: "danger" | "info" | "warning" | "success" | "primary" | "muted" | "default";
};

const tooltip = (it: CalendarItem) =>
  [it.label, [it.sub, ...siteParts(it.site)].filter(Boolean).join(" · ")].filter(Boolean).join(" — ");

/** The left-edge stripe that carries an item's tone when its body is name tags. */
const TONE_STRIPE: Partial<Record<CalendarItem["tone"], string>> = {
  danger: "border-red-500",
  warning: "border-amber-500",
  success: "border-green-500",
  info: "border-sky-500",
  primary: "border-primary",
  muted: "border-muted-foreground/40",
  default: "border-border",
};

/** The same tones as a dot: all a phone's day cell has room for. */
const TONE_DOT: Record<CalendarItem["tone"], string> = {
  danger: "bg-red-500",
  warning: "bg-amber-500",
  success: "bg-green-500",
  info: "bg-sky-500",
  primary: "bg-primary",
  muted: "bg-muted-foreground/50",
  default: "bg-muted-foreground/50",
};

/** An item's dot, in the colour its chip or stripe has in a wide day cell. */
function toneDot(it: CalendarItem) {
  if (it.people?.length) return TONE_DOT[it.tone];
  // A chip without people is red, amber, green or — everything else — sky.
  return it.tone === "danger" || it.tone === "warning" || it.tone === "success"
    ? TONE_DOT[it.tone]
    : TONE_DOT.info;
}

/** Dots a phone's day cell shows before it counts the rest. */
const CELL_DOTS = 3;

/** The keyboard's ring, the same on everything here that can be pressed. */
const FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
/** A control in the toolbar or the date picker: 36px for a mouse, 44px for a thumb. */
const CONTROL = cn(
  "inline-flex h-(--control-h) items-center justify-center rounded-md hover:bg-muted active:bg-muted/70",
  FOCUS
);
const ICON_CONTROL = cn(CONTROL, "w-(--control-h) shrink-0");
/** A day in the date picker's grid: compact for a mouse, a full target for a thumb. */
const PICKER_DAY = "h-8 pointer-coarse:h-(--control-h)";

/** An item's link, or the same box without one when it has nowhere to go. */
function ItemLink({
  href,
  className,
  title,
  children,
}: {
  href?: string;
  className?: string;
  title?: string;
  children: ReactNode;
}) {
  return href ? (
    <Link href={href} className={className} title={title}>
      {children}
    </Link>
  ) : (
    <div className={className} title={title}>
      {children}
    </div>
  );
}

/** One person's name on their own colour. */
function PersonTag({ name, color }: { name: string; color: string }) {
  return (
    <span
      className="max-w-full truncate rounded-full px-1.5 py-px font-medium"
      style={{ backgroundColor: color, color: textOn(color) }}
    >
      {name}
    </span>
  );
}

const MONTHS_SHORT = Array.from({ length: 12 }, (_, i) =>
  format(new Date(2026, i, 1), "MMM", { locale: th })
);

/**
 * The heading over the calendar, which opens a picker suited to the view:
 * a day grid for the day view, whole-week rows for the week view (one tap
 * takes the row), and the twelve months of a year for the month view. What is
 * on screen now is highlighted; a dot marks what has something on it.
 *
 * Its heading climbs: tap "พฤศจิกายน 2026" for the twelve months, tap "2026"
 * for twelve years. Choosing a year or month comes back down a step, so a date
 * far away is three taps, not twenty presses of an arrow.
 */
function DateJump({
  label,
  mode,
  selected,
  itemDays,
  onPick,
}: {
  /** May carry a short and a long form, each shown at the widths it fits. */
  label: ReactNode;
  mode: "day" | "week" | "month";
  /** The day, the week's first day, or the month's first day now shown. */
  selected: Date;
  /** YYYY-MM-DD of every day that has something on it. */
  itemDays: Set<string>;
  onPick: (d: Date) => void;
}) {
  const [open, setOpen] = useState(false);
  // The month (day/week modes) or year (month mode) the picker is showing.
  const [shown, setShown] = useState(() => startOfMonth(selected));
  const base: "days" | "months" = mode === "month" ? "months" : "days";
  const [level, setLevel] = useState<"days" | "months" | "years">(base);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDoc = (ev: PointerEvent) => {
      if (ref.current && !ref.current.contains(ev.target as Node)) setOpen(false);
    };
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") setOpen(false);
    };
    // pointerdown, not mousedown: iOS sends no mouse events for a tap on plain
    // page content, so a tap outside would leave the picker open.
    document.addEventListener("pointerdown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const itemMonths = useMemo(
    () => new Set([...itemDays].map((d) => d.slice(0, 7))),
    [itemDays]
  );
  const today = new Date();
  const pick = (d: Date) => {
    onPick(d);
    setOpen(false);
  };
  const byYear = level === "months";
  const byDecade = level === "years";
  const move = (n: number) =>
    setShown((m) => addMonths(m, byDecade ? 144 * n : byYear ? 12 * n : n));
  /** Twelve years around the shown one, in a block that the arrows step through. */
  const firstYear = Math.floor(shown.getFullYear() / 12) * 12;
  const years = Array.from({ length: 12 }, (_, i) => firstYear + i);
  const itemYears = useMemo(
    () => new Set([...itemDays].map((d) => d.slice(0, 4))),
    [itemDays]
  );

  const weeks: Date[][] = [];
  if (level === "days") {
    const days = eachDayOfInterval({
      start: startOfWeek(startOfMonth(shown)),
      end: endOfWeek(endOfMonth(shown)),
    });
    for (let i = 0; i < days.length; i += 7) weeks.push(days.slice(i, i + 7));
  }

  const dayCell = (d: Date, on: boolean) => (
    <>
      {d.getDate()}
      {itemDays.has(ymd(d)) ? (
        <span
          className={cn(
            "absolute bottom-1 left-1/2 h-1 w-1 -translate-x-1/2 rounded-full",
            on ? "bg-white" : "bg-primary"
          )}
        />
      ) : null}
    </>
  );

  return (
    // On a phone the heading takes the room between the two arrows. The panel
    // is centred under it only beside the sidebar; anywhere narrower that
    // would start it off the left of the screen, so there it hangs from the
    // toolbar's own (positioned) left edge instead.
    <div className="min-w-0 flex-1 sm:flex-none desk:relative" ref={ref}>
      <button
        type="button"
        onClick={() => {
          if (!open) {
            setShown(startOfMonth(selected));
            setLevel(base);
          }
          setOpen(!open);
        }}
        aria-haspopup="dialog"
        aria-expanded={open}
        title={mode === "month" ? "เลือกเดือน" : mode === "week" ? "เลือกสัปดาห์" : "เลือกวันที่"}
        className={cn(
          CONTROL,
          "w-full min-w-0 gap-1.5 whitespace-nowrap px-2 text-sm font-medium sm:w-auto sm:min-w-36"
        )}
      >
        {/* The icon gives its room to the date where the row is tightest. */}
        <CalendarDays className="hidden h-4 w-4 shrink-0 text-muted-foreground sm:block" />
        <span className="min-w-0 truncate">{label}</span>
        <ChevronDown
          className={cn(
            "h-3.5 w-3.5 shrink-0 text-muted-foreground transition-transform",
            open && "rotate-180"
          )}
        />
      </button>
      {open ? (
        <div
          role="dialog"
          aria-label={mode === "month" ? "เลือกเดือน" : mode === "week" ? "เลือกสัปดาห์" : "เลือกวันที่"}
          // 4.5rem is the page's and the card's padding on both sides of a
          // phone: the panel never reaches past the card it belongs to.
          className="absolute left-0 z-50 mt-1 w-[300px] max-w-[calc(100vw-4.5rem)] rounded-lg border border-border bg-card p-3 shadow-lg desk:left-1/2 desk:-translate-x-1/2"
        >
          <div className="mb-2 flex items-center justify-between gap-1">
            <button
              type="button"
              onClick={() => move(-1)}
              className={ICON_CONTROL}
              aria-label={byDecade ? "ช่วงปีก่อนหน้า" : byYear ? "ปีก่อนหน้า" : "เดือนก่อนหน้า"}
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            {byDecade ? (
              <div className="whitespace-nowrap px-2 py-1 text-sm font-medium">
                {years[0]} – {years[11]}
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setLevel(byYear ? "years" : "months")}
                title={byYear ? "เลือกปี" : "เลือกเดือนและปี"}
                // Shrinks before it pushes the next arrow out of a narrow panel.
                className={cn(CONTROL, "min-w-0 gap-1 whitespace-nowrap px-2 text-sm font-medium")}
              >
                <span className="min-w-0 truncate">
                  {byYear ? format(shown, "yyyy") : format(shown, "MMMM yyyy", { locale: th })}
                </span>
                <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
              </button>
            )}
            <button
              type="button"
              onClick={() => move(1)}
              className={ICON_CONTROL}
              aria-label={byDecade ? "ช่วงปีถัดไป" : byYear ? "ปีถัดไป" : "เดือนถัดไป"}
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>

          {byDecade ? (
            <div className="grid grid-cols-3 gap-1.5">
              {years.map((y) => {
                const on = y === selected.getFullYear();
                const now = y === today.getFullYear();
                return (
                  <button
                    key={y}
                    type="button"
                    onClick={() => {
                      setShown(new Date(y, shown.getMonth(), 1));
                      setLevel("months");
                    }}
                    className={cn(
                      "relative h-11 rounded-md text-sm transition-colors",
                      FOCUS,
                      on
                        ? "bg-primary font-medium text-white active:opacity-90"
                        : "hover:bg-muted active:bg-muted/70",
                      !on && now && "font-semibold text-primary ring-1 ring-primary/40"
                    )}
                  >
                    {y}
                    {itemYears.has(String(y)) ? (
                      <span
                        className={cn(
                          "absolute bottom-1.5 left-1/2 h-1 w-1 -translate-x-1/2 rounded-full",
                          on ? "bg-white" : "bg-primary"
                        )}
                      />
                    ) : null}
                  </button>
                );
              })}
            </div>
          ) : byYear ? (
            <div className="grid grid-cols-3 gap-1.5">
              {MONTHS_SHORT.map((name, i) => {
                const m = new Date(shown.getFullYear(), i, 1);
                const on = isSameMonth(m, selected);
                const now = isSameMonth(m, today);
                return (
                  <button
                    key={i}
                    type="button"
                    onClick={() => {
                      // In the month view a month is the answer; otherwise it
                      // is a step back down to that month's days.
                      if (mode === "month") pick(m);
                      else {
                        setShown(m);
                        setLevel("days");
                      }
                    }}
                    className={cn(
                      "relative h-11 rounded-md text-sm transition-colors",
                      FOCUS,
                      on
                        ? "bg-primary font-medium text-white active:opacity-90"
                        : "hover:bg-muted active:bg-muted/70",
                      !on && now && "font-semibold text-primary ring-1 ring-primary/40"
                    )}
                  >
                    {name}
                    {itemMonths.has(format(m, "yyyy-MM")) ? (
                      <span
                        className={cn(
                          "absolute bottom-1.5 left-1/2 h-1 w-1 -translate-x-1/2 rounded-full",
                          on ? "bg-white" : "bg-primary"
                        )}
                      />
                    ) : null}
                  </button>
                );
              })}
            </div>
          ) : (
            <>
              <div className="grid grid-cols-7 text-center text-xs text-muted-foreground">
                {WEEKDAYS.map((w, i) => (
                  <div key={w} className={cn("py-1", i === 0 && SUNDAY_TEXT)}>
                    {w}
                  </div>
                ))}
              </div>
              <div className="space-y-0.5">
                {weeks.map((row) =>
                  mode === "week" ? (
                    // The whole row is one button: a week is picked, not a day.
                    (() => {
                      const on = isSameDay(row[0], startOfWeek(selected));
                      return (
                        <button
                          key={ymd(row[0])}
                          type="button"
                          onClick={() => pick(row[0])}
                          title={`${format(row[0], "d MMM", { locale: th })} – ${format(row[6], "d MMM", { locale: th })}`}
                          className={cn(
                            "grid w-full grid-cols-7 rounded-md transition-colors",
                            FOCUS,
                            on
                              ? "bg-primary text-white active:opacity-90"
                              : "hover:bg-muted active:bg-muted/70"
                          )}
                        >
                          {row.map((d) => (
                            <span
                              key={ymd(d)}
                              className={cn(
                                PICKER_DAY,
                                "relative flex items-center justify-center text-sm",
                                !on && !isSameMonth(d, shown) && "text-muted-foreground/40",
                                !on && isSameDay(d, today) && "font-semibold text-primary"
                              )}
                            >
                              {dayCell(d, on)}
                            </span>
                          ))}
                        </button>
                      );
                    })()
                  ) : (
                    <div key={ymd(row[0])} className="grid grid-cols-7 gap-0.5">
                      {row.map((d) => {
                        const on = isSameDay(d, selected);
                        return (
                          <button
                            key={ymd(d)}
                            type="button"
                            onClick={() => pick(d)}
                            className={cn(
                              PICKER_DAY,
                              "relative rounded text-sm transition-colors",
                              FOCUS,
                              !isSameMonth(d, shown) && "text-muted-foreground/40",
                              on
                                ? "bg-primary font-medium text-white active:opacity-90"
                                : "hover:bg-muted active:bg-muted/70",
                              !on && isSameDay(d, today) && "font-semibold text-primary ring-1 ring-primary/40"
                            )}
                          >
                            {dayCell(d, on)}
                          </button>
                        );
                      })}
                    </div>
                  )
                )}
              </div>
            </>
          )}

          <div className="mt-2 flex justify-end">
            <button
              type="button"
              onClick={() => pick(new Date())}
              className={cn(
                CONTROL,
                "h-8 whitespace-nowrap border border-border px-3 text-xs font-medium pointer-coarse:h-(--control-h)"
              )}
            >
              {mode === "month" ? "เดือนนี้" : mode === "week" ? "สัปดาห์นี้" : "วันนี้"}
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

/** How many fit in a cell before it stops listing and starts counting. */
const PER_CELL = 3;
const PER_CELL_TALL = 7;
const WEEKDAYS = ["อา", "จ", "อ", "พ", "พฤ", "ศ", "ส"];
const ymd = (d: Date) => format(d, "yyyy-MM-dd");
/** Sunday, the day off, is banded so the weeks read at a glance. */
const SUNDAY_BAND = "bg-red-100/80 dark:bg-red-950/40";
const SUNDAY_TEXT = "text-red-600 dark:text-red-400";

/**
 * A month of whatever you give it.
 *
 * A list answers "what is next"; this answers "what does the week of the 14th
 * look like", which is the question someone holding a pen over a rota is
 * actually asking. Rounds, jobs and training courses are different records
 * with different pages behind them, and here they are all one thing: something
 * that has to happen on a day.
 *
 * A cell shows three and counts the rest, because a day with eleven cleanings
 * on it should not be eleven rows tall and neither should the other thirty
 * days. Tapping a day opens the whole of it underneath. On a phone a cell has
 * no room for words at all: it shows a dot per item, and that list is where
 * they are read.
 *
 * With `weekViewKey` it can also show one week: seven tall columns (stacked
 * into an agenda on a phone) with everything on each day written out and
 * nothing counted away. The month/week choice is remembered in this browser
 * under that key. With `dayView` as well there is a third choice, one day,
 * whose body the caller draws.
 */
const VIEWS = ["day", "week", "month"] as const;
type View = (typeof VIEWS)[number];
const VIEW_LABEL: Record<View, string> = { month: "เดือน", week: "สัปดาห์", day: "วัน" };

export function MonthCalendar({
  items,
  tall = false,
  weekViewKey,
  dayView,
  offDays,
}: {
  items: CalendarItem[];
  /** Taller day cells that list more before counting the rest. */
  tall?: boolean;
  /** Offer a week view too, remembering the choice under this storage key. */
  weekViewKey?: string;
  /** Offer a day view (needs weekViewKey): draws the body for one YYYY-MM-DD. */
  dayView?: (date: string) => ReactNode;
  /** YYYY-MM-DD of days off for everyone (holidays): shaded like Sundays. */
  offDays?: Set<string>;
}) {
  const perCell = tall ? PER_CELL_TALL : PER_CELL;
  const [month, setMonth] = useState(() => startOfMonth(new Date()));
  const [week, setWeek] = useState(() => startOfWeek(new Date()));
  const [day, setDay] = useState(() => new Date());
  const [picked, setPicked] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const views: readonly View[] = !weekViewKey
    ? ["month"]
    : dayView
      ? VIEWS
      : ["week", "month"];
  const [storedView, setView] = useStoredChoice<View>(
    weekViewKey ?? "month-calendar.view",
    views,
    "month"
  );
  const view: View = weekViewKey ? storedView : "month";

  const byDay = useMemo(() => {
    const m = new Map<string, CalendarItem[]>();
    for (const it of items) {
      if (!m.has(it.date)) m.set(it.date, []);
      m.get(it.date)!.push(it);
    }
    return m;
  }, [items]);

  const itemDays = useMemo(() => new Set(byDay.keys()), [byDay]);

  const days = useMemo(
    () =>
      eachDayOfInterval({
        start: startOfWeek(startOfMonth(month)),
        end: endOfWeek(endOfMonth(month)),
      }),
    [month]
  );

  const weekDays = useMemo(
    () => eachDayOfInterval({ start: week, end: endOfWeek(week) }),
    [week]
  );

  const today = new Date();
  const inMonth = items.filter((i) => i.date.startsWith(format(month, "yyyy-MM"))).length;
  const weekFrom = ymd(week);
  const weekTo = ymd(endOfWeek(week));
  const inWeek = items.filter((i) => i.date >= weekFrom && i.date <= weekTo).length;
  const pickedItems = picked ? byDay.get(picked) ?? [] : [];

  const dayKey = ymd(day);
  const onDay = byDay.get(dayKey)?.length ?? 0;

  const step = (n: number) =>
    view === "day"
      ? setDay((d) => addDays(d, n))
      : view === "week"
        ? setWeek((w) => addWeeks(w, n))
        : setMonth((m) => addMonths(m, n));
  /** Switching keeps your place: a shorter view opens inside the one you were
   *  on (on today, if today is in it), a longer one around where you were. */
  function switchTo(next: View) {
    if (next === view) return;
    // The date you are "at" in the current view.
    const at =
      view === "day"
        ? day
        : view === "week"
          ? isSameDay(startOfWeek(today), week)
            ? today
            : week
          : isSameMonth(today, month)
            ? today
            : month;
    if (next === "day") setDay(at);
    if (next === "week") setWeek(startOfWeek(at));
    if (next === "month") setMonth(startOfMonth(at));
    setPicked(null);
    setView(next);
  }
  /** Open one day in the day view (from a week column's date). */
  function openDay(d: Date) {
    setDay(d);
    setPicked(null);
    setView("day");
  }
  /** Tapping a day opens its list under the grid; tapping it again closes it. */
  function pickDay(key: string) {
    const opening = picked !== key;
    setPicked(opening ? key : null);
    // The list is below a grid that can be taller than the screen, so a tap
    // high in the month would look like it did nothing. Done from the tap, and
    // only when opening: nothing moves on load or when the view changes.
    if (opening)
      requestAnimationFrame(() =>
        listRef.current?.scrollIntoView({
          behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
            ? "auto"
            : "smooth",
          block: "nearest",
        })
      );
  }
  const weekEnd = endOfWeek(week);
  const weekTitle = isSameMonth(week, weekEnd)
    ? `${format(week, "d")} – ${format(weekEnd, "d MMMM yyyy", { locale: th })}`
    : `${format(week, "d MMM", { locale: th })} – ${format(weekEnd, "d MMM yyyy", { locale: th })}`;
  /** The heading in two lengths: between two thumb-sized arrows a phone has
   *  room for the short one only, and a heading that wraps changes the
   *  toolbar's height from one day to the next. */
  const twoLengths = (short: string, long: string) =>
    short === long ? (
      long
    ) : (
      <>
        <span className="sm:hidden">{short}</span>
        <span className="hidden sm:inline">{long}</span>
      </>
    );
  const title =
    view === "day"
      ? twoLengths(
          format(day, "EEE d MMM yyyy", { locale: th }),
          format(day, "EEEEที่ d MMMM yyyy", { locale: th })
        )
      : view === "week"
        ? twoLengths(
            isSameMonth(week, weekEnd)
              ? `${format(week, "d")} – ${format(weekEnd, "d MMM yyyy", { locale: th })}`
              : weekTitle,
            weekTitle
          )
        : format(month, "MMMM yyyy", { locale: th });

  return (
    <div className="rounded-lg border border-border bg-card p-4 shadow-sm">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        {/* A row of its own on a phone: an arrow at each edge, the date
            between them. Positioned, so the date picker can hang from its
            left edge. */}
        <div className="relative flex w-full min-w-0 items-center gap-1 sm:w-auto">
          <button
            type="button"
            onClick={() => step(-1)}
            aria-label={
              view === "day" ? "วันก่อนหน้า" : view === "week" ? "สัปดาห์ก่อนหน้า" : "เดือนก่อนหน้า"
            }
            className={ICON_CONTROL}
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <DateJump
            label={title}
            mode={view}
            selected={view === "day" ? day : view === "week" ? week : month}
            itemDays={itemDays}
            onPick={(d) => {
              if (view === "day") setDay(d);
              else if (view === "week") setWeek(startOfWeek(d));
              else setMonth(startOfMonth(d));
              setPicked(null);
            }}
          />
          <button
            type="button"
            onClick={() => step(1)}
            aria-label={view === "day" ? "วันถัดไป" : view === "week" ? "สัปดาห์ถัดไป" : "เดือนถัดไป"}
            className={ICON_CONTROL}
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
        {/* The second row on a phone: the view switch at the left, วันนี้ at
            the right, the count in what is left between them. Wider, it
            keeps to the right even when a long date pushes it onto a line
            of its own. */}
        <div className="flex w-full items-center gap-2 text-xs text-muted-foreground sm:ml-auto sm:w-auto sm:gap-3">
          <span
            className={cn(
              "min-w-0 flex-1 truncate sm:flex-none",
              weekViewKey && "order-2 text-center sm:order-none sm:text-left"
            )}
          >
            {view === "day" ? onDay : view === "week" ? inWeek : inMonth} รายการ
            {/* The heading above already says which day, week or month. */}
            <span className="hidden sm:inline">
              {view === "day" ? "ในวันนี้" : view === "week" ? "ในสัปดาห์นี้" : "ในเดือนนี้"}
            </span>
          </span>
          {weekViewKey ? (
            <div
              className="order-1 inline-flex h-(--control-h) shrink-0 overflow-hidden rounded-md border border-border sm:order-none"
              role="group"
              aria-label="มุมมอง"
            >
              {views.map((v) => (
                <button
                  key={v}
                  type="button"
                  aria-pressed={view === v}
                  onClick={() => switchTo(v)}
                  className={cn(
                    // The ring is drawn inside: the group clips what spills out.
                    "whitespace-nowrap px-2.5 font-medium pointer-coarse:px-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                    view === v
                      ? "bg-primary text-white focus-visible:ring-white/80 active:opacity-90"
                      : "text-foreground hover:bg-muted active:bg-muted/70"
                  )}
                >
                  {VIEW_LABEL[v]}
                </button>
              ))}
            </div>
          ) : null}
          <button
            type="button"
            onClick={() => {
              setMonth(startOfMonth(new Date()));
              setWeek(startOfWeek(new Date()));
              setDay(new Date());
              setPicked(null);
            }}
            className={cn(
              CONTROL,
              "order-3 shrink-0 whitespace-nowrap border border-border px-2.5 font-medium text-foreground pointer-coarse:px-3 sm:order-none"
            )}
          >
            วันนี้
          </button>
        </div>
      </div>

      {view === "day" && dayView ? (
        dayView(dayKey)
      ) : view === "week" ? (
        // A week writes everything out: each job a link straight to it, with
        // its people as tags underneath. From a tablet up each day is a tall
        // column; a phone cannot hold seven, so there the days stack into an
        // agenda, one block each, with room for the whole label and the
        // sub-line a mouse would read from the tooltip.
        <div className="grid grid-cols-1 border-t border-border md:grid-cols-7">
          {weekDays.map((d) => {
            const key = ymd(d);
            const list = byDay.get(key) ?? [];
            const dayNumber = cn(
              "inline-flex h-7 min-w-7 items-center justify-center rounded-full px-1 text-sm font-medium md:h-6 md:min-w-6",
              isSameDay(d, today) && "bg-primary text-white"
            );
            return (
              <div
                key={key}
                className={cn(
                  "min-w-0 border-b border-border p-2 last:border-b-0 md:min-h-80 md:border-b-0 md:border-r md:p-1.5 md:last:border-r-0",
                  (d.getDay() === 0 || offDays?.has(key)) && SUNDAY_BAND
                )}
              >
                {/* The agenda's deeper margin keeps the date's enlarged target
                    off the first job underneath. */}
                <div className="mb-2.5 flex items-center gap-1.5 md:mb-1.5 md:border-b md:border-border md:pb-1.5">
                  <span
                    className={cn(
                      "text-xs text-muted-foreground md:text-[11px]",
                      d.getDay() === 0 && cn(SUNDAY_TEXT, "font-medium")
                    )}
                  >
                    <span className="md:hidden">{format(d, "EEEE", { locale: th })}</span>
                    <span className="hidden md:inline">{WEEKDAYS[d.getDay()]}</span>
                  </span>
                  {dayView ? (
                    <button
                      type="button"
                      onClick={() => openDay(d)}
                      title="ดูรายวัน"
                      aria-label={`ดูรายวัน ${format(d, "d MMMM", { locale: th })}`}
                      className={cn(
                        dayNumber,
                        // The number stays small; under a thumb the target
                        // around it grows to 44px.
                        "relative hover:ring-2 hover:ring-primary/40 active:opacity-80 pointer-coarse:after:absolute pointer-coarse:after:-inset-2.5",
                        FOCUS
                      )}
                    >
                      {d.getDate()}
                    </button>
                  ) : (
                    <span className={dayNumber}>{d.getDate()}</span>
                  )}
                  {list.length ? (
                    <span className="ml-auto whitespace-nowrap text-xs text-muted-foreground md:text-[11px]">
                      {list.length}
                      <span className="md:hidden"> รายการ</span>
                    </span>
                  ) : (
                    <span className="ml-auto text-xs text-muted-foreground md:hidden">
                      ไม่มีรายการ
                    </span>
                  )}
                </div>
                <div className="space-y-1">
                  {list.map((it) => (
                    <ItemLink
                      key={it.id}
                      href={it.href}
                      title={tooltip(it)}
                      className={cn(
                        "flex flex-col justify-center rounded border-l-[3px] bg-muted/50 px-2.5 py-1.5 text-sm leading-tight md:px-1.5 md:py-1 md:text-[11px]",
                        // A full-height row in the agenda and on a tablet's columns.
                        "max-md:min-h-11 md:pointer-coarse:min-h-11",
                        it.href && cn("hover:bg-muted active:bg-muted/70", FOCUS),
                        TONE_STRIPE[it.tone] ?? TONE_STRIPE.info
                      )}
                    >
                      <div className="break-words font-medium md:truncate">{it.label}</div>
                      {it.sub ? (
                        <div
                          className={cn(
                            "mt-0.5 break-words text-muted-foreground max-md:text-xs md:truncate",
                            // In a column the people's tags take this line's place.
                            it.people?.length && "md:hidden"
                          )}
                        >
                          {it.sub}
                        </div>
                      ) : null}
                      {it.site ? (
                        <div
                          className={cn(
                            "mt-0.5 text-muted-foreground max-md:text-xs",
                            it.people?.length && "md:hidden"
                          )}
                        >
                          <SiteName stored={it.site} className="md:truncate" />
                        </div>
                      ) : null}
                      {it.people?.length ? (
                        <div className="mt-1 flex flex-wrap items-center gap-0.5 max-md:text-xs">
                          {it.chip ? (
                            <span className="mr-0.5 text-muted-foreground">{it.chip}</span>
                          ) : null}
                          {it.people.map((p) => (
                            <PersonTag key={p.id} {...p} />
                          ))}
                        </div>
                      ) : null}
                    </ItemLink>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
      /* Seven columns at every width, never a sideways scroll. Where a column
         is too narrow to write in (a phone) a day shows a dot per item and
         the day's list underneath carries the words; there the grid also runs
         out to the card's edges (-mx-4 undoes the card's p-4), which is what
         makes each day wide enough for a thumb. */
      <div className="-mx-4 sm:mx-0">
          <div className="grid grid-cols-7 border-b border-border text-center text-xs text-muted-foreground">
            {WEEKDAYS.map((w, i) => (
              <div key={w} className={cn("py-1.5", i === 0 && cn(SUNDAY_BAND, SUNDAY_TEXT, "font-medium"))}>
                {w}
              </div>
            ))}
          </div>
          <div className="grid grid-cols-7">
            {days.map((day) => {
              const key = ymd(day);
              const list = byDay.get(key) ?? [];
              const other = !isSameMonth(day, month);
              return (
                <button
                  type="button"
                  key={key}
                  onClick={() => pickDay(key)}
                  aria-pressed={picked === key}
                  // The cell's words are hidden on a phone, so it is named in full.
                  aria-label={`${format(day, "EEEEที่ d MMMM yyyy", { locale: th })} · ${list.length} รายการ`}
                  className={cn(
                    tall ? "min-h-14 sm:min-h-40" : "min-h-14 sm:min-h-24",
                    // A button centres what it holds; from a tablet up a day
                    // starts at its top-left corner. The seventh of every row
                    // closes on the card's own border, not its own — otherwise
                    // the right edge is drawn twice and the left edge not at all.
                    "flex min-w-0 flex-col items-center justify-start overflow-hidden border-b border-r border-border p-1 text-left sm:items-stretch [&:nth-child(7n)]:border-r-0",
                    "can-hover:hover:bg-muted/40 active:bg-muted/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                    (day.getDay() === 0 || offDays?.has(key)) && SUNDAY_BAND,
                    other && "bg-muted/30",
                    // The ring as well as the tint: on a Sunday or a holiday
                    // the band's own colour would hide the tint.
                    picked === key && "bg-accent/60 ring-2 ring-inset ring-primary"
                  )}
                >
                  <div
                    className={cn(
                      "inline-flex h-6 min-w-6 items-center justify-center rounded-full px-0.5 text-sm font-bold sm:mb-1 sm:h-5 sm:min-w-5 sm:self-start sm:text-xs",
                      // Not on today's filled circle: red on blue cannot be read.
                      day.getDay() === 0 && !isSameDay(day, today) && SUNDAY_TEXT,
                      isSameDay(day, today) && "bg-primary text-white",
                      other && "text-muted-foreground/50"
                    )}
                  >
                    {day.getDate()}
                  </div>
                  {list.length ? (
                    <div
                      className={cn(
                        "mt-1 flex flex-col items-center gap-0.5 sm:hidden",
                        other && "opacity-50"
                      )}
                    >
                      <div className="flex items-center gap-0.5">
                        {list.slice(0, CELL_DOTS).map((it) => (
                          <span
                            key={it.id}
                            className={cn("h-1.5 w-1.5 rounded-full", toneDot(it))}
                          />
                        ))}
                      </div>
                      {/* On its own line: beside three dots it does not fit a 46px day. */}
                      {list.length > CELL_DOTS ? (
                        <span className="text-[11px] leading-none text-muted-foreground">
                          +{list.length - CELL_DOTS}
                        </span>
                      ) : null}
                    </div>
                  ) : null}
                  <div className="hidden space-y-0.5 sm:block">
                    {list.slice(0, perCell).map((it) =>
                      it.people?.length ? (
                        <div
                          key={it.id}
                          title={tooltip(it)}
                          className={cn(
                            "flex flex-wrap items-center gap-0.5 rounded border-l-[3px] bg-muted/50 py-0.5 pl-1 pr-0.5 text-[11px] leading-tight",
                            TONE_STRIPE[it.tone] ?? TONE_STRIPE.info
                          )}
                        >
                          {it.chip ? (
                            <span className="mr-0.5 text-muted-foreground">{it.chip}</span>
                          ) : null}
                          {it.people.map((p) => (
                            <PersonTag key={p.id} {...p} />
                          ))}
                        </div>
                      ) : (
                      <div
                        key={it.id}
                        title={tooltip(it)}
                        className={cn(
                          "truncate rounded px-1 py-0.5 text-[11px] leading-tight",
                          it.tone === "danger"
                            ? "bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-400"
                            : it.tone === "warning"
                              ? "bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-400"
                              : it.tone === "success"
                                ? "bg-green-100 text-green-700 dark:bg-green-950/60 dark:text-green-400"
                                : "bg-sky-100 text-sky-700 dark:bg-sky-950/60 dark:text-sky-400"
                        )}
                      >
                        {it.chip ?? it.label}
                      </div>
                      )
                    )}
                    {list.length > perCell ? (
                      <div className="px-1 text-[11px] text-muted-foreground">
                        +{list.length - perCell} รายการ
                      </div>
                    ) : null}
                  </div>
                </button>
              );
            })}
          </div>
      </div>
      )}

      {view !== "month" ? null : picked ? (
        // The scroll margins are the air around the list when a tap brings it
        // into view. The bars a phone pins to the top and bottom of the screen
        // are not counted here: the root layout's scroll-padding clears them.
        <div
          ref={listRef}
          className="mt-3 scroll-mb-4 scroll-mt-4 sm:mt-4 sm:border-t sm:border-border sm:pt-3"
        >
          <div className="mb-2 text-sm font-medium">
            {fmtDate(picked)}
            <span className="ml-2 text-xs font-normal text-muted-foreground">
              {pickedItems.length} รายการ
            </span>
          </div>
          {pickedItems.length === 0 ? (
            <p className="py-2 text-sm text-muted-foreground">ไม่มีรายการในวันนี้</p>
          ) : (
            <ul className="space-y-1.5">
              {pickedItems.map((it) => (
                <li key={it.id}>
                  <ItemLink
                    href={it.href}
                    className={cn(
                      "flex min-h-(--control-h) items-center gap-3 rounded-md border border-border px-3 py-2",
                      it.href && cn("hover:bg-muted/40 active:bg-muted/70", FOCUS)
                    )}
                  >
                    {/* The tone, without repeating the date the heading gives.
                        The item's own tone, not the cell's: a day cell folds
                        the quiet tones into one colour, this list tells them
                        apart. */}
                    <span
                      aria-hidden
                      className={cn("h-2 w-2 shrink-0 rounded-full", TONE_DOT[it.tone])}
                    />
                    <div className="min-w-0 flex-1">
                      {/* On a phone this list is the only place the label is
                          written, so there it wraps instead of being cut. */}
                      <div className="break-words text-sm font-medium sm:truncate">{it.label}</div>
                      {it.sub ? (
                        <div className="break-words text-xs text-muted-foreground sm:truncate">
                          {it.sub}
                        </div>
                      ) : null}
                      {it.site ? (
                        <div className="text-xs text-muted-foreground">
                          <SiteName stored={it.site} className="sm:truncate" />
                        </div>
                      ) : null}
                      {it.people?.length ? (
                        <div className="mt-1 flex flex-wrap gap-1">
                          {it.people.map((p) => (
                            <PersonTag key={p.id} {...p} />
                          ))}
                        </div>
                      ) : null}
                    </div>
                    {it.href ? (
                      <ChevronRight aria-hidden className="h-4 w-4 shrink-0 text-muted-foreground" />
                    ) : null}
                  </ItemLink>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : (
        <p className="mt-2 text-center text-xs text-muted-foreground sm:hidden">
          แตะวันที่เพื่อดูรายการ
        </p>
      )}
    </div>
  );
}
