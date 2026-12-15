"use client";

import * as React from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown, Search, X } from "lucide-react";
import { cn } from "@/lib/utils";

export type ComboboxOption = { value: string; label: string; hint?: string };

/** The gap kept between a popover and the edge it is held inside. */
const EDGE = 8;

/**
 * Where a popover hung under `anchor` can go without running off the screen.
 *
 * A list or calendar is usually wider than the field that opens it — the field
 * may be the third column of a phone-width form — so anchoring it to the
 * field's left edge puts its far side off screen, and the page (or the dialog)
 * starts scrolling sideways. It is slid back instead, as far as it has to go
 * and no further; sliding rather than flipping to the other edge, because from
 * a middle column a flipped one leaves by the left, where no scrolling reaches.
 *
 * The edge is the nearest ancestor that clips or scrolls (the dialog's overlay,
 * the page's main column), not the window: inside one of those, what is past
 * its edge is cut off or scrolled, whatever the window has room for.
 *
 * `widthFor` picks the width from the room there is. Returns `left` measured
 * from the anchor's own left edge, for a popover absolutely positioned in it.
 * Reads layout, so call it from an event handler or an effect.
 */
export function clampPopover(
  anchor: HTMLElement,
  widthFor: (available: number, anchorWidth: number) => number,
  align: "left" | "right" = "left"
): { left: number; width: number } {
  const r = anchor.getBoundingClientRect();
  let lo = 0;
  let hi = document.documentElement.clientWidth;
  for (let p = anchor.parentElement; p; p = p.parentElement) {
    if (getComputedStyle(p).overflowX === "visible") continue;
    const edge = p.getBoundingClientRect().left + p.clientLeft;
    lo = Math.max(lo, edge);
    // clientWidth leaves out a scrollbar, which the popover must not sit under.
    hi = Math.min(hi, edge + p.clientWidth);
    break;
  }
  const width = Math.round(widthFor(Math.max(0, hi - lo - EDGE * 2), r.width));
  const wanted = align === "right" ? r.right - width : r.left;
  const x = Math.max(lo + EDGE, Math.min(wanted, hi - EDGE - width));
  return { left: Math.round(x - r.left), width };
}

/**
 * Where the list is drawn. `top` is only set for the compact one, which is
 * fixed to the window rather than positioned inside its field.
 */
type Place = {
  left: number;
  width: number;
  top?: number;
  /** Opens upwards: `top` is then the list's bottom edge. */
  up?: boolean;
  listMax?: number;
};

const samePlace = (a: Place, b: Place) =>
  a.left === b.left &&
  a.width === b.width &&
  a.top === b.top &&
  a.up === b.up &&
  a.listMax === b.listMax;

/**
 * Draws its children on <body> instead of where they are written. Only ever
 * rendered once a list is open, which is in the browser, so `document` is there.
 */
function OnBody({ children }: { children: React.ReactNode }) {
  return createPortal(children, document.body);
}

/**
 * A single-select that is typed into rather than scrolled through, for the
 * places a plain <Select> stopped working: there are 2,488 sites, and a native
 * dropdown of that many options is unusable even when every one is present.
 *
 * Matching is on the label and hint together, so a site can be found by its
 * customer as readily as by its own name. Only a slice of the matches is put in
 * the DOM — a thousand <li> elements per keystroke is its own kind of unusable —
 * and the count of what is left over is shown so nobody assumes the list ended.
 */
export function Combobox({
  options,
  value,
  onChange,
  placeholder = "เลือก…",
  emptyText = "ไม่พบรายการที่ค้นหา",
  allowClear = true,
  disabled,
  id,
  className,
  compact = false,
  allowCustom = false,
  "aria-label": ariaLabel,
}: {
  options: ComboboxOption[];
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  emptyText?: string;
  allowClear?: boolean;
  disabled?: boolean;
  id?: string;
  className?: string;
  /** Sized to sit in a table's filter row rather than a form. */
  compact?: boolean;
  /**
   * Offer what was typed as a value of its own. For a field whose vocabulary
   * lives in the data — a machine kind, say — the next new one has to be
   * enterable without a code change.
   */
  allowCustom?: boolean;
  /** Names the field where no <label> points at it, as in a table's filter row. */
  "aria-label"?: string;
}) {
  // Open is "has somewhere to be drawn": the list is placed at the moment it
  // opens, so it never appears in one spot and jumps to another.
  const [place, setPlace] = React.useState<Place | null>(null);
  const open = place !== null;
  const [query, setQuery] = React.useState("");
  const [active, setActive] = React.useState(0);
  const rootRef = React.useRef<HTMLDivElement>(null);
  const triggerRef = React.useRef<HTMLButtonElement>(null);
  const panelRef = React.useRef<HTMLDivElement>(null);
  const inputRef = React.useRef<HTMLInputElement>(null);
  const listRef = React.useRef<HTMLUListElement>(null);

  const selected = React.useMemo(
    () => options.find((o) => o.value === value) ?? null,
    [options, value]
  );

  const matches = React.useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter((o) =>
      `${o.label} ${o.hint ?? ""}`.toLowerCase().includes(q)
    );
  }, [options, query]);

  /** How many matches get rendered; the rest are reachable by typing more. */
  const VISIBLE = 100;
  const typed = query.trim();
  // Checked against values as well as labels: the synthetic row's value is the
  // typed text, and a collision with a real option doubles a React key.
  const isNew =
    allowCustom &&
    typed !== "" &&
    !options.some(
      (o) => o.label.toLowerCase() === typed.toLowerCase() || o.value === typed
    );
  const shown = [
    ...(isNew ? [{ value: typed, label: typed, hint: "ใช้ค่าที่พิมพ์" }] : []),
    ...matches.slice(0, VISIBLE),
  ];
  const hidden = matches.length - Math.min(matches.length, VISIBLE);

  /** Works out where the list goes, from where the field is right now. */
  function measure(): Place | null {
    const root = rootRef.current;
    if (!root) return null;

    if (!compact) {
      // In a form the list is positioned inside the field and scrolls with
      // it. It is at least 20rem wide however narrow its column — in a 100px
      // one, a list of company names would show six characters of each.
      return clampPopover(root, (available, own) =>
        Math.max(own, Math.min(320, available))
      );
    }

    // In a table's filter row the field sits inside the table's sideways
    // scroller, which cuts off anything hanging out of it: on a table of two
    // rows the list ended after two options. So that list is drawn on <body>,
    // fixed to the window, from the field's position on screen.
    const r = root.getBoundingClientRect();
    const vv = window.visualViewport;
    const viewTop = vv?.offsetTop ?? 0;
    const viewBottom = viewTop + (vv?.height ?? window.innerHeight);
    // The column has scrolled out of sight; a list with no field is no use.
    if (r.width === 0 || r.bottom < viewTop || r.top > viewBottom) return null;

    const vw = document.documentElement.clientWidth;
    const width = Math.min(Math.max(r.width, 224), vw - EDGE * 2);
    const left = Math.max(EDGE, Math.min(r.left, vw - EDGE - width));
    const below = viewBottom - r.bottom - EDGE;
    const above = r.top - viewTop - EDGE;
    const up = below < 220 && above > below;
    // The search box and the "showing n of m" line come out of the room too.
    const listMax = Math.max(96, Math.min(256, (up ? above : below) - 88));
    return {
      left: Math.round(left),
      width: Math.round(width),
      top: Math.round(up ? r.top - 4 : r.bottom + 4),
      up,
      listMax: Math.round(listMax),
    };
  }

  function close() {
    setPlace(null);
  }

  // The page moved under an open list: put it back where its field now is.
  // Never close it for this — on a phone, opening the keyboard for the search
  // box scrolls and resizes the page, and the list would shut as it opened.
  const reposition = React.useEffectEvent((e: Event) => {
    // Scrolling the list itself moves nothing that matters here.
    if (
      e.type === "scroll" &&
      e.target instanceof Node &&
      panelRef.current?.contains(e.target)
    ) {
      return;
    }
    const next = measure();
    // Under a thumb, the keyboard that comes up for the search box can cover
    // the field for a moment, before the browser has brought the box back
    // into view. Nobody has left: the list stays where it was.
    if (
      !next &&
      document.activeElement === inputRef.current &&
      window.matchMedia("(pointer: coarse)").matches
    ) {
      return;
    }
    setPlace((prev) => (prev && next && samePlace(prev, next) ? prev : next));
  });

  React.useEffect(() => {
    if (!open) return;
    // pointerdown, not mousedown: iOS only makes mouse events for taps on
    // things it considers clickable, so a tap on blank space left the list open.
    function onDown(e: PointerEvent) {
      const t = e.target as Node;
      // The compact list is drawn outside the root, so it is asked separately.
      if (rootRef.current?.contains(t) || panelRef.current?.contains(t)) return;
      setPlace(null);
    }
    // Escape closes the list and nothing else. Caught on the way down and
    // stopped there: the same key press would otherwise go on to the dialog
    // this field sits in and close the whole form.
    function onKey(e: KeyboardEvent) {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      setPlace(null);
      triggerRef.current?.focus({ preventScroll: true });
    }
    const onMove = (e: Event) => reposition(e);
    const vv = window.visualViewport;
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey, true);
    window.addEventListener("resize", onMove);
    if (compact) {
      // Capture, because scroll does not bubble and the scroller may be
      // anything between here and the window.
      window.addEventListener("scroll", onMove, true);
      vv?.addEventListener("resize", onMove);
      vv?.addEventListener("scroll", onMove);
    }
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey, true);
      window.removeEventListener("resize", onMove);
      window.removeEventListener("scroll", onMove, true);
      vv?.removeEventListener("resize", onMove);
      vv?.removeEventListener("scroll", onMove);
    };
  }, [open, compact]);

  // Keep the highlighted row in view while arrowing through a long list.
  // Guarded on `open`: firing while closed can scroll the surrounding modal.
  React.useEffect(() => {
    if (!open) return;
    listRef.current?.children[active]?.scrollIntoView({ block: "nearest" });
  }, [active, open, shown.length]);

  function openList() {
    if (disabled) return;
    const next = measure();
    if (!next) return;
    setPlace(next);
    setQuery("");
    setActive(0);
    // The search box takes the focus only where there is a keyboard to type
    // on. Under a thumb that would raise the on-screen one over the list
    // every time a picker is tapped, even one of four options; the box is
    // still there, one tap away, for the lists that need it.
    if (!window.matchMedia("(pointer: coarse)").matches) {
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  }

  /**
   * Hands the value up, and tells the DOM around it that something changed.
   * This control is a button, so picking in it fires none of the events an
   * <input> would, and a form watching for edits would never hear about it.
   * The event goes out from the root, never from the search box, so a
   * listener can tell a pick from a search keystroke — and from the root by
   * ref, because the compact list is not inside it to bubble up through.
   */
  function commit(next: string) {
    onChange(next);
    rootRef.current?.dispatchEvent(new Event("change", { bubbles: true }));
  }

  function choose(option: ComboboxOption) {
    commit(option.value);
    close();
    // The row that was clicked is about to go; without this the focus goes
    // with it and the next Tab starts from the top of the page.
    triggerRef.current?.focus({ preventScroll: true });
  }

  // One click handler for the whole list, which finds the row it landed on
  // from the row's data-option (its index in `shown`).
  function onListClick(e: React.MouseEvent) {
    const row = (e.target as Element).closest<HTMLElement>("[data-option]");
    const option = row ? shown[Number(row.dataset.option)] : undefined;
    if (option) choose(option);
  }

  // On the root rather than the search box: under a thumb the box is not
  // focused, and the arrow keys of a tablet's keyboard still have to work.
  // Keys pressed in the compact list reach here too — React bubbles through
  // a portal to the component that rendered it.
  function onKeyDown(e: React.KeyboardEvent) {
    if (!open) {
      // As on a native select: the arrows open it.
      if (
        (e.key === "ArrowDown" || e.key === "ArrowUp") &&
        e.target === triggerRef.current
      ) {
        e.preventDefault();
        openList();
      }
      return;
    }
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((i) => Math.min(i + 1, shown.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((i) => Math.max(i - 1, 0));
    } else if (e.key === "Enter") {
      // On the clear button, Enter means clear.
      if ((e.target as Element).closest("[data-combobox-clear]")) return;
      e.preventDefault();
      if (shown[active]) choose(shown[active]);
    } else if (e.key === "Tab") {
      // Tab leaves the picker. The focus is put on the field first, so the
      // browser moves on from there and not from a search box that has just
      // been taken off the page.
      triggerRef.current?.focus({ preventScroll: true });
      close();
    }
  }

  const clearable = allowClear && selected !== null && !disabled;

  const list = place ? (
    <div
      ref={panelRef}
      // The compact list is outside the root, so it carries the marker itself.
      data-popover-open={compact ? "" : undefined}
      className={cn(
        "overflow-hidden rounded-md border border-border bg-card text-foreground shadow-lg",
        compact
          ? cn("fixed z-[60]", place.up && "-translate-y-full")
          : "absolute z-50 mt-1"
      )}
      style={{ left: place.left, top: place.top, width: place.width }}
    >
      <div className="flex items-center gap-2 border-b border-border px-2.5">
        <Search className="h-4 w-4 shrink-0 text-muted-foreground" />
        <input
          ref={inputRef}
          data-combobox-search
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(0);
          }}
          placeholder="พิมพ์เพื่อค้นหา…"
          aria-label="ค้นหา"
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="none"
          spellCheck={false}
          className="h-9 w-full min-w-0 bg-transparent text-sm outline-none placeholder:text-muted-foreground pointer-coarse:h-11"
        />
      </div>

      <ul
        ref={listRef}
        onClick={onListClick}
        className="max-h-64 overflow-y-auto overscroll-contain py-1"
        style={place.listMax ? { maxHeight: place.listMax } : undefined}
      >
        {shown.length === 0 ? (
          <li className="px-3 py-2 text-sm text-muted-foreground">{emptyText}</li>
        ) : (
          shown.map((o, i) => (
            <li key={o.value}>
              <button
                type="button"
                data-option={i}
                onMouseEnter={() => setActive(i)}
                onFocus={() => setActive(i)}
                className={cn(
                  "flex w-full items-start gap-2 px-3 py-1.5 text-left text-sm font-normal outline-none active:bg-muted pointer-coarse:py-2.5",
                  i === active && "bg-muted"
                )}
              >
                <Check
                  className={cn(
                    "mt-0.5 h-3.5 w-3.5 shrink-0",
                    o.value === value ? "text-primary" : "invisible"
                  )}
                />
                <span className="min-w-0">
                  {/* Two lines, not one: with every company starting "บริษัท",
                      the part that tells two apart is at the end. */}
                  <span className="line-clamp-2 break-words">{o.label}</span>
                  {o.hint ? (
                    <span className="block truncate text-xs text-muted-foreground">{o.hint}</span>
                  ) : null}
                </span>
              </button>
            </li>
          ))
        )}
      </ul>

      {hidden > 0 ? (
        <div className="border-t border-border px-3 py-1.5 text-xs font-normal text-muted-foreground">
          แสดง {shown.length} จาก {matches.length.toLocaleString("th-TH")} รายการ — พิมพ์เพิ่มเพื่อค้นหาให้แคบลง
        </div>
      ) : null}
    </div>
  ) : null;

  return (
    <div
      ref={rootRef}
      data-combobox
      // Tells the dialog around it that Escape belongs to the list for now.
      data-popover-open={open ? "" : undefined}
      onKeyDown={onKeyDown}
      className={cn("relative", className)}
    >
      <button
        ref={triggerRef}
        type="button"
        id={id}
        disabled={disabled}
        aria-label={ariaLabel}
        aria-expanded={open}
        onClick={() => (open ? close() : openList())}
        className={cn(
          "flex w-full items-center gap-2 rounded-md border text-left transition-colors",
          compact
            ? "h-[26px] border-border bg-background pl-2 pr-7 text-xs font-normal pointer-coarse:h-9 pointer-coarse:text-sm"
            : "h-(--control-h) border-input bg-card pl-3 pr-9 text-sm shadow-sm",
          // Room for the clear button, so the label stops short of it.
          clearable &&
            (compact ? "pr-10 pointer-coarse:pr-9" : "pr-12 pointer-coarse:pr-11"),
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:border-ring",
          "disabled:cursor-not-allowed disabled:opacity-50"
        )}
      >
        <span className={cn("truncate", !selected && "text-muted-foreground")}>
          {selected ? selected.label : placeholder}
        </span>
      </button>

      {clearable ? (
        <button
          type="button"
          data-combobox-clear
          aria-label="ล้างค่า"
          onClick={() => commit("")}
          className={cn(
            "absolute top-1/2 flex -translate-y-1/2 items-center justify-center rounded p-0.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground active:bg-border/70",
            "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
            // Under a thumb it takes the arrow's place and the field's whole
            // height. An 18px cross beside the arrow was a coin toss between
            // clearing the value and opening the list, and clearing a customer
            // takes the site and contact chosen under it along.
            "pointer-coarse:right-px pointer-coarse:h-[calc(100%-2px)] pointer-coarse:rounded-md pointer-coarse:p-0",
            compact ? "right-5 pointer-coarse:w-9" : "right-7 pointer-coarse:w-11"
          )}
        >
          <X
            className={
              compact
                ? "h-3 w-3 pointer-coarse:h-3.5 pointer-coarse:w-3.5"
                : "h-3.5 w-3.5 pointer-coarse:h-4 pointer-coarse:w-4"
            }
          />
        </button>
      ) : null}
      <ChevronDown
        className={cn(
          "pointer-events-none absolute top-1/2 -translate-y-1/2 text-muted-foreground",
          compact ? "right-1.5 h-3.5 w-3.5" : "right-2.5 h-4 w-4",
          clearable && "pointer-coarse:hidden"
        )}
      />

      {compact && list ? <OnBody>{list}</OnBody> : list}
    </div>
  );
}
