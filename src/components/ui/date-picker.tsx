"use client";

import { useEffect, useEffectEvent, useRef, useState } from "react";
import {
  addMonths,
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
import { CalendarDays, ChevronLeft, ChevronRight, Clock } from "lucide-react";
import { cn } from "@/lib/utils";
import { clampPopover } from "@/components/ui/combobox";
import { ClockPicker } from "@/components/ui/clock-picker";

const pad = (n: number) => String(n).padStart(2, "0");
const parse = (s: string): Date | null => {
  if (!s) return null;
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d;
};
/** Date -> datetime-local string "YYYY-MM-DDTHH:mm". */
const toStr = (d: Date) =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
const dmy = (d: Date) => `${pad(d.getDate())}-${pad(d.getMonth() + 1)}-${d.getFullYear()}`;

/**
 * Single date(+time) picker with a Thai calendar and DD-MM-YYYY display —
 * replaces native datetime-local inputs whose format follows the browser
 * locale (mm/dd/yyyy). `value` is a datetime-local string; onChange emits
 * the same (or "" when cleared).
 */
export function DatePicker({
  value,
  onChange,
  withTime = true,
  placeholder = "เลือกวันที่",
  defaultTime = "09:00",
  align = "left",
  disabled = false,
  id,
}: {
  value: string;
  onChange: (value: string) => void;
  withTime?: boolean;
  placeholder?: string;
  /** The time a day gets when picked with no value yet, "HH:mm". */
  defaultTime?: string;
  /**
   * Which edge of the field the calendar lines up with when there is room for
   * either. It is kept on screen whichever is asked for, so this is a
   * preference, not something a narrow column needs.
   */
  align?: "left" | "right";
  disabled?: boolean;
  /** For a <Label htmlFor>. */
  id?: string;
}) {
  const d = parse(value);
  // Open is "has somewhere to be drawn": the calendar is placed as it opens.
  const [place, setPlace] = useState<{ left: number; width: number } | null>(null);
  const open = place !== null;
  const [view, setView] = useState<Date>(d ?? new Date());
  // Read when the calendar opens rather than while drawing it.
  const [today, setToday] = useState<Date | null>(null);
  // The clock face takes the calendar's place while a time is being picked.
  const [clock, setClock] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  /** 300px where there is room, and never past the edge of the screen. */
  function measure() {
    return ref.current
      ? clampPopover(ref.current, (available) => Math.min(300, available), align)
      : null;
  }

  // Turning a phone changes where the edge is; the calendar follows it.
  const reposition = useEffectEvent(() => setPlace(measure()));

  useEffect(() => {
    if (!open) return;
    // pointerdown, not mousedown: iOS only makes mouse events for taps on
    // things it considers clickable, so a tap on blank space left it open.
    function onDown(ev: PointerEvent) {
      if (ref.current && !ref.current.contains(ev.target as Node)) setPlace(null);
    }
    // Escape closes the calendar and nothing else — stopped here so the same
    // key press does not go on to close the dialog this field sits in.
    function onKey(ev: KeyboardEvent) {
      if (ev.key !== "Escape") return;
      ev.stopPropagation();
      setPlace(null);
      triggerRef.current?.focus({ preventScroll: true });
    }
    const onResize = () => reposition();
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey, true);
    window.addEventListener("resize", onResize);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey, true);
      window.removeEventListener("resize", onResize);
    };
  }, [open]);

  function toggleOpen() {
    if (open) {
      setPlace(null);
      return;
    }
    // Jump the calendar to the selected month at the moment of opening.
    if (d) setView(startOfMonth(d));
    setToday(new Date());
    setClock(false);
    setPlace(measure());
  }

  const time = d ? `${pad(d.getHours())}:${pad(d.getMinutes())}` : defaultTime;

  /**
   * Hands the value up, and tells the DOM around it that something changed.
   * A day is picked by clicking a button, which fires none of the events a
   * field would — and a dialog deciding whether a stray tap outside it would
   * lose anything listens for exactly those. Same contract as Combobox.
   */
  function emit(next: string) {
    onChange(next);
    ref.current?.dispatchEvent(new Event("change", { bubbles: true }));
  }

  function clickDay(day: Date) {
    const [h, m] = time.split(":").map(Number);
    const nd = new Date(day);
    nd.setHours(h || 0, m || 0, 0, 0);
    emit(toStr(nd));
    if (!withTime) {
      setPlace(null);
      triggerRef.current?.focus({ preventScroll: true });
    }
  }

  const days = eachDayOfInterval({
    start: startOfWeek(startOfMonth(view), { weekStartsOn: 0 }),
    end: endOfWeek(endOfMonth(view), { weekStartsOn: 0 }),
  });

  const summary = d ? dmy(d) + (withTime ? ` ${time}` : "") : placeholder;

  return (
    <div
      className="relative"
      ref={ref}
      // Tells the dialog around it that Escape belongs to the calendar for now.
      data-popover-open={open ? "" : undefined}
    >
      <button
        ref={triggerRef}
        type="button"
        id={id}
        disabled={disabled}
        aria-expanded={open}
        onClick={toggleOpen}
        className={cn(
          "flex h-(--control-h) w-full items-center gap-2 rounded-md border border-input bg-card px-3 text-left text-sm shadow-sm transition-colors hover:bg-muted/40 active:bg-muted/70",
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:border-ring",
          "disabled:cursor-not-allowed disabled:opacity-50"
        )}
      >
        <CalendarDays className="h-4 w-4 shrink-0 text-muted-foreground" />
        <span className={cn("truncate", !d && "text-muted-foreground")}>{summary}</span>
      </button>

      {place ? (
        <div
          className="absolute z-50 mt-1 rounded-md border border-border bg-card p-3 shadow-lg"
          style={{ left: place.left, width: place.width }}
        >
          {clock && d ? (
            <ClockPicker
              value={time}
              onCancel={() => setClock(false)}
              onOk={(t) => {
                const [h, m] = t.split(":").map(Number);
                const nd = new Date(d);
                nd.setHours(h, m, 0, 0);
                emit(toStr(nd));
                setClock(false);
                setPlace(null);
                triggerRef.current?.focus({ preventScroll: true });
              }}
            />
          ) : (
          <>
          <div className="mb-2 flex items-center justify-between">
            <button
              type="button"
              onClick={() => setView(addMonths(view, -1))}
              className="rounded p-1 hover:bg-muted active:bg-border/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:p-3"
              aria-label="เดือนก่อนหน้า"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <div className="whitespace-nowrap text-sm font-medium">
              {format(view, "MMMM yyyy", { locale: th })}
            </div>
            <button
              type="button"
              onClick={() => setView(addMonths(view, 1))}
              className="rounded p-1 hover:bg-muted active:bg-border/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:p-3"
              aria-label="เดือนถัดไป"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>

          <div className="grid grid-cols-7 text-center text-[11px] text-muted-foreground">
            {["อา", "จ", "อ", "พ", "พฤ", "ศ", "ส"].map((w) => (
              <div key={w} className="py-1">
                {w}
              </div>
            ))}
          </div>
          <div className="grid grid-cols-7 gap-0.5">
            {days.map((day) => {
              const picked = d !== null && isSameDay(day, d);
              const isToday = today !== null && isSameDay(day, today);
              return (
                <button
                  key={day.toISOString()}
                  type="button"
                  onClick={() => clickDay(day)}
                  aria-pressed={picked}
                  aria-current={isToday ? "date" : undefined}
                  className={cn(
                    "h-8 rounded text-sm transition-colors pointer-coarse:h-10",
                    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    !isSameMonth(day, view) && "text-muted-foreground/40",
                    picked
                      ? "bg-primary font-medium text-primary-foreground"
                      : "hover:bg-muted active:bg-border/70",
                    // Today is marked whether or not it is the day picked.
                    isToday && !picked && "font-semibold text-primary ring-1 ring-inset ring-primary/40"
                  )}
                >
                  {day.getDate()}
                </button>
              );
            })}
          </div>

          {withTime ? (
            <div className="mt-3 flex items-center justify-between gap-2">
              <span className="text-xs text-muted-foreground">เวลา</span>
              {/* Opens the clock face; a day has to be picked first. */}
              <button
                type="button"
                disabled={!d}
                onClick={() => setClock(true)}
                aria-label={`เลือกเวลา ${time}`}
                className="flex h-8 items-center gap-2 rounded-md border border-input bg-card px-3 text-sm font-medium tabular-nums hover:bg-muted/40 active:bg-muted/70 focus-visible:border-ring focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 pointer-coarse:h-11"
              >
                <Clock className="h-4 w-4 text-muted-foreground" />
                {time}
              </button>
            </div>
          ) : null}

          <div className="mt-3 flex items-center justify-between">
            {/* Erasing the date sits on the same row as "done": the padding
                gives each its own target, the margin keeps the text in line. */}
            <button
              type="button"
              onClick={() => emit("")}
              className="-my-1 -ml-2 rounded px-2 py-1 text-xs text-muted-foreground hover:text-destructive active:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:-my-2 pointer-coarse:-ml-3 pointer-coarse:px-3 pointer-coarse:py-3 pointer-coarse:text-sm"
            >
              ล้าง
            </button>
            <button
              type="button"
              onClick={() => {
                setPlace(null);
                triggerRef.current?.focus({ preventScroll: true });
              }}
              className="rounded bg-primary px-3 py-1 text-xs font-medium text-primary-foreground hover:bg-primary/90 active:bg-primary/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-card pointer-coarse:px-5 pointer-coarse:py-2.5 pointer-coarse:text-sm"
            >
              เสร็จ
            </button>
          </div>
          </>
          )}
        </div>
      ) : null}
    </div>
  );
}
