"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import { cn } from "@/lib/utils";

type ChipProps = {
  active: boolean;
  /** Shown after the label, so a chip says how much it hides. */
  count?: number;
  className?: string;
  children: React.ReactNode;
} & (
  | { onClick: () => void; href?: undefined }
  // A filter that lives in the URL (a server-rendered page) is a link.
  | { href: string; onClick?: () => void }
);

/**
 * A pill that is either the chosen one or not. Filters, mostly.
 *
 * Never shrinks and never breaks its label: in a tight row it is the row that
 * gives (see ChipRow), not the pill. 32px under a mouse, 40px under a thumb.
 */
export function Chip({ active, onClick, href, count, className, children }: ChipProps) {
  const classes = cn(
    "inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3 text-xs font-medium transition-colors",
    "pointer-coarse:h-10 pointer-coarse:px-4 pointer-coarse:text-sm",
    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background",
    active
      ? "border-primary bg-primary text-primary-foreground active:opacity-90"
      : "border-border bg-card text-muted-foreground hover:bg-muted hover:text-foreground active:bg-muted/70",
    className
  );
  const body = (
    <>
      {children}
      {count !== undefined ? (
        <span
          className={cn(
            "rounded-full px-1.5 text-[11px] tabular-nums",
            active ? "bg-white/20" : "bg-muted"
          )}
        >
          {count}
        </span>
      ) : null}
    </>
  );

  if (href !== undefined) {
    return (
      <Link
        href={href}
        onClick={onClick}
        aria-current={active ? "true" : undefined}
        className={classes}
      >
        {body}
      </Link>
    );
  }
  return (
    <button type="button" onClick={onClick} aria-pressed={active} className={classes}>
      {body}
    </button>
  );
}

/**
 * A row of filter chips.
 *
 * Under a mouse it wraps, as a row of pills always has. Under a thumb it is
 * one line that swipes sideways: seven status chips wrapped onto three lines
 * was most of a phone's first screen. Decided by the pointer and not the
 * width, because a wheel cannot scroll a row that hides its scrollbar.
 *
 * `oneLine` is for a row too long to wrap — dozens of tags, which under a
 * mouse were three lines of a toolbar. It is one line at every pointer, and
 * under a mouse the scrollbar shows, being the only way to move the row.
 *
 * `className` goes to the outer box — margins, and `flex-1` inside a toolbar.
 */
export function ChipRow({
  label,
  oneLine,
  className,
  children,
  ...props
}: Omit<React.HTMLAttributes<HTMLDivElement>, "children"> & {
  /** What the row filters by ("สังกัดงาน"), shown ahead of the chips. */
  label?: React.ReactNode;
  /** Never wrap: one line that scrolls sideways under a mouse as well. */
  oneLine?: boolean;
  children: React.ReactNode;
}) {
  const rowRef = useRef<HTMLDivElement>(null);
  const lastActive = useRef<Element | null>(null);

  // A remembered filter can leave the chosen chip off the edge of the line
  // after a reload, saying nothing about why the list is short. The row only
  // knows which chip is chosen by looking, so this runs after every render and
  // acts once per change. It moves the row only: never when nothing overflows
  // (a mouse), and never when the row itself is off screen, where bringing a
  // chip into view would drag the page there with it.
  useEffect(() => {
    const row = rowRef.current;
    if (!row) return;
    const active = row.querySelector(
      '[aria-pressed="true"], [aria-current]:not([aria-current="false"])'
    );
    if (active === lastActive.current) return;
    lastActive.current = active;
    if (!active || row.scrollWidth <= row.clientWidth) return;
    const box = row.getBoundingClientRect();
    if (box.top < 0 || box.bottom > window.innerHeight) return;
    const chip = active.getBoundingClientRect();
    if (chip.left >= box.left && chip.right <= box.right) return;
    active.scrollIntoView({ inline: "nearest", block: "nearest" });
  });

  return (
    <div
      role="group"
      aria-label={typeof label === "string" ? label : undefined}
      className={cn("min-w-0 max-w-full", className)}
      {...props}
    >
      {/* The padding and its matching negative margin give a focus ring room
          inside the scroller, which would otherwise clip it. */}
      <div
        ref={rowRef}
        className={cn(
          "flex items-center gap-1.5 pointer-coarse:gap-2",
          oneLine
            ? "-m-1 flex-nowrap overflow-x-auto overscroll-x-contain p-1 pointer-coarse:[scrollbar-width:none] pointer-coarse:[&::-webkit-scrollbar]:hidden"
            : "no-scrollbar flex-wrap pointer-coarse:-m-1 pointer-coarse:flex-nowrap pointer-coarse:overflow-x-auto pointer-coarse:overscroll-x-contain pointer-coarse:p-1"
        )}
      >
        {label ? (
          <span className="mr-0.5 shrink-0 whitespace-nowrap text-xs font-medium text-muted-foreground">
            {label}
          </span>
        ) : null}
        {children}
      </div>
    </div>
  );
}
