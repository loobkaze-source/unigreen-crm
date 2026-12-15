"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown } from "lucide-react";
import { USER_ROLES } from "@/lib/roles";
import { cn } from "@/lib/utils";

/**
 * Compact multi-select for a member's roles. A member can hold several at once
 * (Technician + Safety, Sales + Manager, …), so a plain <select> no longer
 * fits. Shows the picked roles inline and opens a checkbox panel.
 *
 * The panel is portalled to <body> with fixed positioning: the users table
 * sits in an overflow container, which would otherwise clip it.
 */
export function RoleMultiSelect({
  value,
  onChange,
  disabled = false,
  className,
  placeholder = "— ยังไม่กำหนด —",
  id,
}: {
  value: string[];
  onChange: (roles: string[]) => void;
  disabled?: boolean;
  className?: string;
  placeholder?: string;
  /** Goes on the button, for a <Label htmlFor>. */
  id?: string;
}) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{
    left: number;
    top?: number;
    bottom?: number;
    maxHeight: number;
  } | null>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  function openPanel() {
    const r = buttonRef.current?.getBoundingClientRect();
    if (!r) return;
    // What the list needs to show every role: its rows are taller under a thumb.
    const wanted = window.matchMedia("(pointer: coarse)").matches ? 460 : 340;
    const below = window.innerHeight - r.bottom - 12;
    const above = r.top - 12;
    const left = Math.max(8, Math.min(r.left, window.innerWidth - 224 - 8));
    // Flip above the button when there isn't room for the panel below it.
    // Either way it is no taller than the room it was given, and scrolls.
    setPos(
      below < wanted && above > below
        ? { left, bottom: window.innerHeight - r.top + 4, maxHeight: Math.max(160, above) }
        : { left, top: r.bottom + 4, maxHeight: Math.max(160, below) }
    );
    setOpen(true);
  }

  // A fixed panel would drift away from its button on scroll/resize — close it.
  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => {
      // Scrolling the panel's own list is fine.
      if (e.type === "scroll" && panelRef.current?.contains(e.target as Node)) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      buttonRef.current?.focus({ preventScroll: true });
    };
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    document.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  function toggle(role: string) {
    const next = value.includes(role)
      ? value.filter((r) => r !== role)
      : [...value, role];
    // Keep a stable order so the primary role (and the label) don't jump around.
    onChange(USER_ROLES.filter((r) => next.includes(r)));
  }

  return (
    <div
      className={cn("relative", className)}
      // Here as well as on the panel: a dialog looks for an open list inside
      // itself, and the panel is drawn outside it.
      data-popover-open={open ? "" : undefined}
    >
      <button
        ref={buttonRef}
        type="button"
        id={id}
        disabled={disabled}
        aria-haspopup="true"
        aria-expanded={open}
        onClick={() => (open ? setOpen(false) : openPanel())}
        className={cn(
          // At least a field's height, and taller when the roles wrap.
          "flex min-h-(--control-h) w-full items-center gap-1.5 rounded-md border border-input bg-card px-2.5 py-1.5 text-left text-sm shadow-sm transition-colors",
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:border-ring",
          "disabled:cursor-not-allowed disabled:opacity-50",
          !disabled && "hover:bg-muted/40 active:bg-muted/70"
        )}
      >
        <span className="flex min-w-0 flex-1 flex-wrap gap-1">
          {value.length === 0 ? (
            <span className="text-muted-foreground">{placeholder}</span>
          ) : (
            value.map((r) => (
              <span
                key={r}
                className="rounded bg-accent px-1.5 py-0.5 text-xs font-medium text-accent-foreground"
              >
                {r}
              </span>
            ))
          )}
        </span>
        <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" />
      </button>

      {open && !disabled && pos
        ? createPortal(
            <>
              {/* Click-away catcher */}
              <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} />
              <div
                ref={panelRef}
                role="group"
                aria-label="บทบาท"
                // Drawn outside whatever holds the button, so a dialog around
                // it needs telling that Escape and Tab belong to this list.
                data-popover-open=""
                className="fixed z-50 w-56 overflow-y-auto overscroll-contain rounded-md border border-border bg-card p-1 shadow-lg"
                style={pos}
              >
                {USER_ROLES.map((r) => {
                  const on = value.includes(r);
                  return (
                    <button
                      key={r}
                      type="button"
                      role="checkbox"
                      aria-checked={on}
                      onClick={() => toggle(r)}
                      className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-sm transition-colors hover:bg-muted active:bg-border/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring pointer-coarse:min-h-11 pointer-coarse:px-3"
                    >
                      <span
                        className={cn(
                          "flex h-4 w-4 shrink-0 items-center justify-center rounded border",
                          on ? "border-primary bg-primary text-primary-foreground" : "border-input"
                        )}
                      >
                        {on ? <Check className="h-3 w-3" /> : null}
                      </span>
                      {r}
                    </button>
                  );
                })}
                <p className="px-2 py-1.5 text-xs text-muted-foreground">
                  เลือกได้หลายบทบาท · admin ได้สิทธิ์ทุกอย่าง
                </p>
              </div>
            </>,
            document.body
          )
        : null}
    </div>
  );
}
