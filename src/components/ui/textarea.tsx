"use client";

import * as React from "react";
import { cn } from "@/lib/utils";

export const Textarea = React.forwardRef<
  HTMLTextAreaElement,
  React.TextareaHTMLAttributes<HTMLTextAreaElement>
>(({ className, rows = 4, autoFocus, ...props }, ref) => {
  const own = React.useRef<HTMLTextAreaElement>(null);
  // [] — as in Input: the same element for as long as this is mounted.
  React.useImperativeHandle(ref, () => own.current as HTMLTextAreaElement, []);

  // As in Input: `autoFocus` is honoured for a mouse and ignored under a
  // thumb, where it would raise the keyboard over the dialog it belongs to.
  // Given in an effect so the attribute is never part of the markup.
  const wantsFocus = React.useRef(autoFocus);
  React.useEffect(() => {
    if (!wantsFocus.current) return;
    if (window.matchMedia("(pointer: coarse)").matches) return;
    own.current?.focus();
  }, []);

  return (
    <textarea
      ref={own}
      rows={rows}
      className={cn(
        // min-h: a one-row textarea is still as tall as the field beside it.
        "flex min-h-(--control-h) w-full min-w-0 rounded-md border border-input bg-card px-3 py-2 text-sm shadow-sm transition-colors",
        "placeholder:text-muted-foreground",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:border-ring",
        "disabled:cursor-not-allowed disabled:opacity-50",
        className
      )}
      {...props}
    />
  );
});
Textarea.displayName = "Textarea";
