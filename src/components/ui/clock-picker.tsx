"use client";

import { useRef, useState } from "react";
import { cn } from "@/lib/utils";

const pad = (n: number) => String(n).padStart(2, "0");

/*
 * The dial is drawn in a 240-unit box and scaled to fit. Hours sit on two
 * rings, as on a phone's clock: 1-12 outside, 13-23 and 00 inside, so a whole
 * day is one tap without an AM/PM switch. Minutes are one ring, labelled
 * every five, and a drag reaches any minute in between.
 */
const SIZE = 240;
const C = SIZE / 2;
const OUTER = 98;
const INNER = 64;
const DOT = 17;

/** Where a label at step `i` of 12 sits, 12 o'clock first, clockwise. */
function at(i: number, r: number) {
  const a = (i * 30 - 90) * (Math.PI / 180);
  return { x: C + r * Math.cos(a), y: C + r * Math.sin(a) };
}

const outerHour = (i: number) => (i === 0 ? 12 : i);
const innerHour = (i: number) => (i === 0 ? 0 : i + 12);

/**
 * A clock face to pick a time on: the hour first, then the minute, then
 * ตกลง. Nothing is handed up until ตกลง; ยกเลิก leaves the time as it was.
 * `value` and what `onOk` gets are "HH:mm", 24-hour.
 */
export function ClockPicker({
  value,
  onOk,
  onCancel,
}: {
  value: string;
  onOk: (value: string) => void;
  onCancel: () => void;
}) {
  const [h0, m0] = value.split(":").map(Number);
  const [h, setH] = useState(Number.isFinite(h0) ? h0 : 9);
  const [m, setM] = useState(Number.isFinite(m0) ? m0 : 0);
  const [mode, setMode] = useState<"hour" | "minute">("hour");
  const svgRef = useRef<SVGSVGElement>(null);
  const dragging = useRef(false);

  /** The hour or minute under the pointer. */
  function pick(ev: React.PointerEvent) {
    const svg = svgRef.current;
    if (!svg) return;
    const box = svg.getBoundingClientRect();
    const x = ((ev.clientX - box.left) / box.width) * SIZE - C;
    const y = ((ev.clientY - box.top) / box.height) * SIZE - C;
    // 0 at 12 o'clock, clockwise, 0-360.
    const deg = (Math.atan2(y, x) * 180) / Math.PI + 90;
    const angle = (deg + 360) % 360;
    if (mode === "hour") {
      const i = Math.round(angle / 30) % 12;
      const inner = Math.hypot(x, y) < (OUTER + INNER) / 2;
      setH(inner ? innerHour(i) : outerHour(i));
    } else {
      setM(Math.round(angle / 6) % 60);
    }
  }

  function onDown(ev: React.PointerEvent<SVGSVGElement>) {
    dragging.current = true;
    ev.currentTarget.setPointerCapture(ev.pointerId);
    pick(ev);
  }
  function onMove(ev: React.PointerEvent) {
    if (dragging.current) pick(ev);
  }
  function onUp() {
    if (!dragging.current) return;
    dragging.current = false;
    // An hour picked moves on to the minutes, as a phone's clock does.
    if (mode === "hour") setMode("minute");
  }

  /** Arrow keys step the hand; Enter moves on, then confirms. */
  function onKey(ev: React.KeyboardEvent) {
    const step =
      ev.key === "ArrowUp" || ev.key === "ArrowRight" ? 1 : ev.key === "ArrowDown" || ev.key === "ArrowLeft" ? -1 : 0;
    if (step) {
      ev.preventDefault();
      if (mode === "hour") setH((v) => (v + step + 24) % 24);
      else setM((v) => (v + step + 60) % 60);
    } else if (ev.key === "Enter") {
      ev.preventDefault();
      if (mode === "hour") setMode("minute");
      else onOk(`${pad(h)}:${pad(m)}`);
    }
  }

  // Where the hand points.
  const hand =
    mode === "hour"
      ? at(h % 12, h === 0 || h > 12 ? INNER : OUTER)
      : (() => {
          const a = (m * 6 - 90) * (Math.PI / 180);
          return { x: C + OUTER * Math.cos(a), y: C + OUTER * Math.sin(a) };
        })();

  const labels =
    mode === "hour"
      ? [
          ...Array.from({ length: 12 }, (_, i) => ({ v: outerHour(i), ...at(i, OUTER), inner: false })),
          ...Array.from({ length: 12 }, (_, i) => ({ v: innerHour(i), ...at(i, INNER), inner: true })),
        ]
      : Array.from({ length: 12 }, (_, i) => ({ v: i * 5, ...at(i, OUTER), inner: false }));
  const chosen = mode === "hour" ? h : m;

  const segment = (on: boolean) =>
    cn(
      "rounded-md px-2 py-1 text-3xl font-semibold tabular-nums transition-colors",
      "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
      on ? "bg-primary/10 text-primary" : "text-muted-foreground hover:bg-muted"
    );

  return (
    <div>
      <div className="mb-2 flex items-center justify-center gap-1">
        <button type="button" className={segment(mode === "hour")} onClick={() => setMode("hour")} aria-label="เลือกชั่วโมง">
          {pad(h)}
        </button>
        <span className="text-3xl font-semibold text-muted-foreground">:</span>
        <button type="button" className={segment(mode === "minute")} onClick={() => setMode("minute")} aria-label="เลือกนาที">
          {pad(m)}
        </button>
      </div>
      <p className="mb-1 text-center text-xs text-muted-foreground">
        {mode === "hour" ? "แตะเลือกชั่วโมง (วงใน 13–00)" : "แตะหรือลากเลือกนาที"}
      </p>

      <svg
        ref={svgRef}
        viewBox={`0 0 ${SIZE} ${SIZE}`}
        role="slider"
        tabIndex={0}
        aria-label={mode === "hour" ? "ชั่วโมง" : "นาที"}
        aria-valuemin={0}
        aria-valuemax={mode === "hour" ? 23 : 59}
        aria-valuenow={chosen}
        aria-valuetext={`${pad(h)}:${pad(m)}`}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        onKeyDown={onKey}
        // The page must not scroll under a finger dragging the hand.
        className="mx-auto block w-full max-w-[240px] cursor-pointer touch-none select-none rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <circle cx={C} cy={C} r={C - 2} className="fill-muted" />
        <line x1={C} y1={C} x2={hand.x} y2={hand.y} strokeWidth={2} className="stroke-primary" />
        <circle cx={C} cy={C} r={3.5} className="fill-primary" />
        <circle cx={hand.x} cy={hand.y} r={DOT} className="fill-primary" />
        {labels.map((l) => {
          const on = l.v === chosen;
          return (
            <text
              key={`${l.inner ? "i" : "o"}${l.v}`}
              x={l.x}
              y={l.y}
              textAnchor="middle"
              dominantBaseline="central"
              className={cn(
                "pointer-events-none tabular-nums",
                l.inner ? "text-[11px]" : "text-[13px]",
                on ? "fill-primary-foreground font-semibold" : l.inner ? "fill-muted-foreground" : "fill-foreground"
              )}
            >
              {mode === "minute" || l.inner ? pad(l.v) : l.v}
            </text>
          );
        })}
      </svg>

      <div className="mt-3 flex items-center justify-end gap-2">
        <button
          type="button"
          onClick={onCancel}
          className="rounded px-3 py-1 text-xs text-muted-foreground hover:bg-muted active:bg-border/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:px-4 pointer-coarse:py-2.5 pointer-coarse:text-sm"
        >
          ยกเลิก
        </button>
        <button
          type="button"
          onClick={() => onOk(`${pad(h)}:${pad(m)}`)}
          className="rounded bg-primary px-3 py-1 text-xs font-medium text-primary-foreground hover:bg-primary/90 active:bg-primary/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-card pointer-coarse:px-5 pointer-coarse:py-2.5 pointer-coarse:text-sm"
        >
          ตกลง
        </button>
      </div>
    </div>
  );
}
