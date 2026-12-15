import * as React from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Classes that say where the control sits in its row and how wide it is:
 * width, margin, flex and grid placement — and whether it is there at all.
 * `hidden` and the `block` that undoes it go together: split between the two
 * elements, a `hidden sm:block` select would never come back. Matched on the
 * utility itself, with any `sm:` / `pointer-coarse:` prefix taken off first.
 */
const PLACEMENT =
  /^-?(?:m[trblxyse]?-|w-|min-w-|max-w-|flex-|grow|shrink|basis-|col-|row-|self-|justify-self-|place-self-|order-)|^(?:hidden|block|inline-block)$/;

/**
 * Splits a caller's `className` in two. The control is a <select> inside a
 * wrapper that carries the arrow, and the wrapper is what the row lays out —
 * so a `w-44` left on the <select> gave a 176px box in a full-width wrapper,
 * with the arrow stranded at the far end of the row. Placement goes to the
 * wrapper; looks (height, text, border, colour) stay on the <select>.
 */
function splitClassName(className: string | undefined) {
  const outer: string[] = [];
  const inner: string[] = [];
  for (const c of (className ?? "").split(/\s+/)) {
    if (!c) continue;
    const utility = c.slice(c.lastIndexOf(":") + 1).replace(/^!/, "");
    (PLACEMENT.test(utility) ? outer : inner).push(c);
  }
  return { outer: outer.join(" "), inner: inner.join(" ") };
}

export interface SelectProps
  extends React.SelectHTMLAttributes<HTMLSelectElement> {
  /** Classes for the wrapper, for the rare one `className` would not route there. */
  wrapperClassName?: string;
}

export const Select = React.forwardRef<HTMLSelectElement, SelectProps>(
  ({ className, wrapperClassName, children, ...props }, ref) => {
    const { outer, inner } = splitClassName(className);
    return (
      // w-full min-w-0: a <select>'s automatic minimum size is its widest option,
      // so one holding an asset name is a row that cannot shrink — and the phone
      // scrolls sideways for the length of a serial number.
      <div className={cn("relative w-full min-w-0", outer, wrapperClassName)}>
        <select
          ref={ref}
          className={cn(
            "flex h-(--control-h) w-full min-w-0 appearance-none truncate rounded-md border border-input bg-card pl-3 pr-9 text-sm shadow-sm transition-colors",
            "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:border-ring",
            "disabled:cursor-not-allowed disabled:opacity-50",
            inner
          )}
          {...props}
        >
          {children}
        </select>
        <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
      </div>
    );
  }
);
Select.displayName = "Select";
