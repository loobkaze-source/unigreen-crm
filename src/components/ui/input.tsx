"use client";

import * as React from "react";
import { cn } from "@/lib/utils";

/** Native date/time pickers render in the element's locale — force a day-first,
 *  24-hour format (DD/MM/YYYY) instead of the browser default (US MM/DD, AM/PM). */
const DATE_TYPES = ["date", "datetime-local", "time", "month", "week"];

export const Input = React.forwardRef<
  HTMLInputElement,
  React.InputHTMLAttributes<HTMLInputElement>
>(({ className, type = "text", lang, autoFocus, ...props }, ref) => {
  const own = React.useRef<HTMLInputElement>(null);
  // [] — the element is the same one for as long as this is mounted; without
  // it a caller's callback ref would be cleared and set again on every render.
  React.useImperativeHandle(ref, () => own.current as HTMLInputElement, []);

  /**
   * `autoFocus` means "start typing here" — for a keyboard. Under a thumb it
   * means the on-screen keyboard is up before the dialog has been read, over
   * the half of it that holds the buttons. So the attribute is never rendered
   * and the focus is given here instead, once on mount as the attribute would,
   * and only where the pointer is a mouse. Asked in an effect, not while
   * rendering, so the server and the browser draw the same thing.
   */
  const wantsFocus = React.useRef(autoFocus);
  React.useEffect(() => {
    if (!wantsFocus.current) return;
    if (window.matchMedia("(pointer: coarse)").matches) return;
    own.current?.focus();
  }, []);

  return (
    <input
      ref={own}
      type={type}
      lang={lang ?? (DATE_TYPES.includes(type) ? "en-GB" : undefined)}
      className={cn(
        // min-w-0: a text input's automatic minimum size is its `size` attribute
        // — about 20 characters — so two of them in a flex row cannot shrink
        // below ~360px and push the whole phone screen sideways.
        "flex h-(--control-h) w-full min-w-0 rounded-md border border-input bg-card px-3 py-1 text-sm shadow-sm transition-colors",
        "placeholder:text-muted-foreground",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:border-ring",
        "disabled:cursor-not-allowed disabled:opacity-50",
        className
      )}
      {...props}
    />
  );
});
Input.displayName = "Input";
