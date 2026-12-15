"use client";

import * as React from "react";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";

export type ModalSize = "sm" | "md" | "lg" | "xl";

const WIDTHS: Record<ModalSize, string> = {
  sm: "max-w-sm",
  md: "max-w-lg",
  lg: "max-w-2xl",
  // For the long two- and three-column forms, which at 2xl ran to several
  // screens of height while two thirds of a desktop's width stood empty.
  xl: "max-w-4xl",
};

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** What Tab can reach inside `root`, in order, leaving out anything not on screen. */
function focusables(root: HTMLElement) {
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
    (el) => el.tabIndex >= 0 && el.getClientRects().length > 0
  );
}

/**
 * Focus without side effects: no scrolling, and no on-screen keyboard — under
 * a thumb, focus handed back to a text field would raise it over the screen
 * the user has just returned to, so there the field is left alone.
 */
function focusQuietly(el: Element | null | undefined) {
  if (!(el instanceof HTMLElement) || !el.isConnected) return false;
  const typesInto =
    el.matches("input, textarea, select") || el.isContentEditable;
  if (typesInto && window.matchMedia("(pointer: coarse)").matches) return false;
  el.focus({ preventScroll: true });
  return true;
}

/** As much of `CloseWatcher` as is used here; TypeScript's DOM types lack it. */
type BackWatcher = EventTarget & { destroy(): void };

/**
 * What each open dialog does when the phone's back button is pressed, in the
 * order they opened. Only the last — the one on top — is asked.
 */
const openDialogs: Array<() => void> = [];
let backWatcher: BackWatcher | null = null;

/**
 * On Android, back closes the dialog on top instead of leaving the page: it is
 * how a layer over the screen is dismissed there, and leaving takes a
 * half-filled form with it.
 *
 * The browser is asked to report the press (a CloseWatcher), rather than given
 * a history entry of the dialog's own to step back over, as the signature pad
 * is. A dialog is closed from code far more often than the pad — by its own
 * Save, with a refresh or a move to another page straight after, or with the
 * dialog still open — and an entry would have to come off again each time, by
 * a step back that cannot be kept apart from a navigation starting in the same
 * moment, or not at all once the new page is on top of it. Nothing goes on the
 * history stack here, so there is nothing to take off it and nothing for the
 * router to see. Where the browser has no CloseWatcher, back leaves the page.
 *
 * Android only: nowhere else is there a back button to report. The one other
 * thing a watcher reports is Escape, which the dialog handles for itself.
 *
 * One watcher for every dialog, not one each: a browser keeps apart only as
 * many as there were touches between them, and closes the rest together.
 */
function watchBack() {
  if (backWatcher || openDialogs.length === 0) return;
  const Watcher = /\bAndroid\b/.test(navigator.userAgent)
    ? (window as { CloseWatcher?: new () => BackWatcher }).CloseWatcher
    : undefined;
  if (!Watcher) return;
  let watcher: BackWatcher;
  try {
    watcher = new Watcher();
  } catch {
    // Refused (the page is on its way out): back then does what it always did.
    return;
  }
  backWatcher = watcher;
  watcher.addEventListener("close", () => {
    if (backWatcher !== watcher) return;
    backWatcher = null;
    // A watcher is spent by the one press it reports. The next is set up
    // first, so a dialog that stays open — it asked its question, or closed a
    // picker instead — has the following press too.
    watchBack();
    openDialogs[openDialogs.length - 1]?.();
  });
}

/** The last dialog has closed: back is the browser's again. */
function unwatchBack() {
  if (openDialogs.length > 0 || !backWatcher) return;
  const watcher = backWatcher;
  backWatcher = null;
  watcher.destroy();
}

export function Modal({
  open,
  onClose,
  title,
  description,
  children,
  size = "md",
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children: React.ReactNode;
  /** `lg` and `xl` fill a phone's screen as a sheet; `sm` and `md` stay a card. */
  size?: ModalSize;
}) {
  /**
   * Whether anything has been typed or picked since this opened. A click that
   * lands on the backdrop is as often a miss as an intention, and a long form
   * lost to one is what this guards against — a dialog nobody has touched
   * still closes on the first click, because there is nothing to lose.
   */
  const [touched, setTouched] = React.useState(false);
  const [confirming, setConfirming] = React.useState(false);
  const overlayRef = React.useRef<HTMLDivElement>(null);
  const panelRef = React.useRef<HTMLDivElement>(null);
  const confirmRef = React.useRef<HTMLDivElement>(null);
  /** Where the focus was when the "close?" question came up, to go back to. */
  const askedFromRef = React.useRef<Element | null>(null);
  const titleId = React.useId();

  // Opening or closing starts the question over; the dialog outlives its own
  // open state, so a form filled in once would otherwise stay "touched".
  const [wasOpen, setWasOpen] = React.useState(open);
  if (wasOpen !== open) {
    setWasOpen(open);
    setTouched(false);
    setConfirming(false);
  }

  function ask() {
    askedFromRef.current = document.activeElement;
    setConfirming(true);
  }

  /** "Keep editing": the question goes away and the focus returns to the form. */
  function keepEditing() {
    setConfirming(false);
    const from = askedFromRef.current;
    const panel = panelRef.current;
    if (!(from && panel?.contains(from) && focusQuietly(from))) {
      panel?.focus({ preventScroll: true });
    }
  }

  function requestClose() {
    if (touched) ask();
    else onClose();
  }

  // An effect event reads the latest touched/confirming without putting them
  // in the deps — the keydown listener and the body overflow are set up once
  // per open, not torn down and rebuilt on every keystroke in the form.
  const onEscape = React.useEffectEvent(() => {
    // While the question is up, Escape answers it rather than closing behind it.
    if (confirming) keepEditing();
    else if (touched) ask();
    else onClose();
  });

  /** The phone's back button, when this is the dialog on top. */
  const onBack = React.useEffectEvent(() => {
    // The signature pad covers any dialog, and keeps an entry of its own on
    // the history stack for back to use up: the press is handed on to it.
    if (window.history.state?.signaturePad) {
      window.history.back();
      return;
    }
    // An open list or calendar closes first and the form under it stays, as
    // on Escape — and it is told with that key, the one they all listen for.
    const picker = document.querySelector("[data-popover-open]");
    if (picker) {
      const focused = document.activeElement;
      (focused && picker.contains(focused) ? focused : picker).dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })
      );
      return;
    }
    // Otherwise back is Escape: the question if anything was filled in, "keep
    // editing" if the question is already up, and closed if there is nothing
    // to lose.
    onEscape();
  });

  React.useEffect(() => {
    if (!open) return;
    const back = () => onBack();
    openDialogs.push(back);
    watchBack();
    return () => {
      const at = openDialogs.indexOf(back);
      if (at !== -1) openDialogs.splice(at, 1);
      unwatchBack();
    };
  }, [open]);

  React.useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        // Where back is being watched for, the browser would go on to report
        // this same key press there as well, as a second request to close.
        // It is dealt with here (or left to a picker, below) and ends here.
        if (backWatcher) e.preventDefault();
        // A list or calendar open inside the dialog takes Escape for itself
        // and closes; the form under it stays. Pickers mark themselves with
        // data-popover-open while open. Looked for in the overlay rather than
        // from the event's target: the focus is often not in the picker at all
        // (Safari does not focus a button that is clicked).
        const target = e.target as Element | null;
        if (
          overlayRef.current?.querySelector("[data-popover-open]") ||
          target?.closest?.("[data-popover-open]")
        ) {
          return;
        }
        onEscape();
      } else if (e.key === "Tab") {
        keepTabInside(e);
      }
    };

    /**
     * Tab goes round the dialog instead of out into the page behind the
     * backdrop — or round the "close?" question while that is up. Only the two
     * ends are handled; in between, the browser's own order is right.
     */
    const keepTabInside = (e: KeyboardEvent) => {
      const panel = panelRef.current;
      if (!panel) return;
      const scope = confirmRef.current ?? panel;
      const active = document.activeElement;
      // A dialog opened on top of this one, or a picker drawn outside it,
      // looks after its own keys.
      const dialog = active?.closest('[role="dialog"], [role="alertdialog"]');
      if (dialog && dialog !== panel && dialog !== confirmRef.current) return;
      if (
        active &&
        !overlayRef.current?.contains(active) &&
        active.closest("[data-popover-open]")
      ) {
        return;
      }

      const items = focusables(scope);
      if (items.length === 0) {
        e.preventDefault();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      const inside = !!active && active !== scope && scope.contains(active);
      if (e.shiftKey ? !inside || active === first : !inside || active === last) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
      }
    };

    // Capture: this has to see the key before anything inside the dialog
    // reacts to it. A picker that closes on Escape is gone from the page by
    // the time the event would have bubbled up here, and the check above
    // would find nothing open.
    document.addEventListener("keydown", onKey, true);
    // Restore whatever was there before — another overlay may own it too.
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey, true);
      document.body.style.overflow = prevOverflow;
    };
  }, [open]);

  /**
   * The dialog takes the focus when it opens and gives it back when it closes.
   *
   * It is the panel that is focused, not the first field: that is enough for
   * Tab and a screen reader to start inside the dialog, and it does not raise
   * a phone's keyboard. A field that asked for `autoFocus` takes it from here
   * a moment later (see Input), where there is a real keyboard to type on.
   *
   * A layout effect, so the opener is read before any of that happens — and
   * so that, when one dialog is swapped for another, the old one has handed
   * the focus back before the new one looks for it.
   */
  React.useLayoutEffect(() => {
    if (!open) return;
    const panel = panelRef.current;
    if (!panel) return;
    const active = document.activeElement;
    const opener = active && !panel.contains(active) ? active : null;
    if (!panel.contains(document.activeElement)) {
      panel.focus({ preventScroll: true });
    }
    return () => {
      // The row that opened it may have been redrawn since; focusQuietly
      // leaves a node that is no longer on the page alone.
      focusQuietly(opener);
    };
  }, [open]);

  React.useEffect(() => {
    const el = panelRef.current;
    if (!open || !el) return;
    const touch = (e: Event) => {
      // Typing into a picker's search box is looking for a value, not entering one.
      const t = e.target as HTMLElement | null;
      if (t?.closest?.("[data-combobox-search]")) return;
      setTouched(true);
    };
    el.addEventListener("input", touch);
    el.addEventListener("change", touch);
    return () => {
      el.removeEventListener("input", touch);
      el.removeEventListener("change", touch);
    };
  }, [open]);

  if (!open) return null;

  // The two large sizes hold the long forms. On a phone they are the whole
  // screen — a card with margins leaves ~320px of a 390px screen for fields.
  const sheet = size === "lg" || size === "xl";

  return (
    <div
      ref={overlayRef}
      className={cn(
        // This overlay is the one thing that scrolls, not the panel: the
        // pickers inside open as absolutely positioned lists and calendars,
        // and a panel with its own overflow would cut them off at its edge.
        "fixed inset-0 z-50 flex items-start justify-center overflow-y-auto overscroll-contain",
        // A field that is focused (or failed validation) is scrolled into
        // view; the padding is what stops it coming to rest underneath the
        // sticky title bar or the sticky row of buttons.
        "scroll-pt-[calc(5rem+env(safe-area-inset-top))] scroll-pb-[calc(5.5rem+env(safe-area-inset-bottom))]",
        // The page is drawn edge to edge (viewport-fit=cover), so the gutter
        // round the card is the usual one or the notch / home indicator,
        // whichever is wider. The phone sheet has no gutter; its own bars
        // carry the insets instead. Only the sides are padding: above and
        // below, the gutter is the panel's margin, because sticky bars stop
        // at a scroller's padding and the fields would scroll past in the gap.
        !sheet &&
          "pr-[max(0.75rem,env(safe-area-inset-right))] pl-[max(0.75rem,env(safe-area-inset-left))]",
        "sm:pr-[max(1.5rem,env(safe-area-inset-right))] sm:pl-[max(1.5rem,env(safe-area-inset-left))]"
      )}
    >
      <div
        className="fixed inset-0 bg-slate-900/40 backdrop-blur-sm"
        onClick={requestClose}
        aria-hidden
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        data-sheet={sheet ? "" : undefined}
        className={cn(
          // No overflow here, ever (not even for the rounded corners): it
          // would make the panel the scroller the sticky bars stick to, and
          // they would stop sticking to the screen.
          "group/modal relative z-10 flex w-full flex-col rounded-xl border border-border bg-card shadow-xl outline-none",
          // The body's padding, as variables: ModalFooter undoes exactly this
          // much to run edge to edge, so the two cannot drift apart.
          "[--modal-pb:1rem] [--modal-px:1rem] sm:[--modal-px:1.25rem]",
          sheet
            ? "max-sm:min-h-full max-sm:rounded-none max-sm:border-0 max-sm:[--modal-pb:max(1rem,env(safe-area-inset-bottom))]"
            : "mt-[calc(1rem+max(0.75rem,env(safe-area-inset-top)))] mb-[max(0.75rem,env(safe-area-inset-bottom))]",
          // The gutter, plus a little air above the card — less of it on a
          // short screen (a phone on its side), where 40px is a tenth of the
          // height.
          "sm:mt-[calc(min(2.5rem,4vh)+max(1.5rem,env(safe-area-inset-top)))] sm:mb-[max(1.5rem,env(safe-area-inset-bottom))]",
          WIDTHS[size]
        )}
      >
        {/* Sticky, so the title and the way out stay on screen down a long form. */}
        <div
          className={cn(
            "sticky z-20 flex items-start justify-between gap-3 border-b border-border bg-card px-(--modal-px) py-3 sm:py-4",
            // One pixel inside the panel's own radius, to sit within its
            // border. The sheet has no corners, and starts below the notch;
            // a card's bar stops below the notch instead of sliding under it.
            sheet
              ? "max-sm:top-0 max-sm:pt-[calc(0.75rem+env(safe-area-inset-top))] sm:top-[env(safe-area-inset-top)] sm:rounded-t-[calc(0.75rem-1px)]"
              : "top-[env(safe-area-inset-top)] rounded-t-[calc(0.75rem-1px)]"
          )}
        >
          <div className="min-w-0 py-0.5">
            <h2 id={titleId} className="break-words text-base font-semibold">
              {title}
            </h2>
            {description ? (
              <p className="mt-0.5 break-words text-sm text-muted-foreground">
                {description}
              </p>
            ) : null}
          </div>
          {/* 44px for a thumb. The negative margins let it overhang the bar's
              padding, so the target is that big without the bar growing. */}
          <button
            type="button"
            onClick={requestClose}
            className="-my-2 -mr-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground active:bg-border/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            aria-label="ปิด"
            title="ปิด"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <div
          className={cn(
            "px-(--modal-px) pb-(--modal-pb) pt-4",
            // In the phone sheet, a form shorter than the screen would leave
            // its buttons floating mid-sheet. Where the body (or the form in
            // it) ends in a ModalFooter, it becomes a column that fills the
            // sheet, and the footer's auto margin takes it to the bottom. A
            // body with no ModalFooter in it stays an ordinary block.
            sheet &&
              "max-sm:grow max-sm:has-[>[data-modal-footer]]:flex max-sm:has-[>[data-modal-footer]]:flex-col max-sm:has-[>*>[data-modal-footer]]:flex max-sm:has-[>*>[data-modal-footer]]:flex-col max-sm:[&>*:has(>[data-modal-footer])]:flex max-sm:[&>*:has(>[data-modal-footer])]:grow max-sm:[&>*:has(>[data-modal-footer])]:flex-col"
          )}
        >
          {children}
        </div>
      </div>

      {confirming ? (
        <div
          className="fixed inset-0 z-20 flex items-center justify-center bg-slate-900/40 p-4"
          onClick={keepEditing}
        >
          <div
            ref={confirmRef}
            role="alertdialog"
            aria-modal="true"
            aria-labelledby={`${titleId}-ask`}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-xs rounded-xl border border-border bg-card p-5 shadow-xl"
          >
            <h3 id={`${titleId}-ask`} className="text-base font-semibold">
              ปิดหน้าต่างนี้?
            </h3>
            <p className="mt-1 text-sm text-muted-foreground">
              สิ่งที่กรอกไว้จะไม่ถูกบันทึก
            </p>
            <div className="mt-4 flex justify-end gap-2">
              <Button variant="secondary" onClick={keepEditing} autoFocus>
                กรอกต่อ
              </Button>
              <Button variant="destructive" onClick={onClose}>
                ปิดโดยไม่บันทึก
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

/**
 * The row of buttons that ends a dialog's form — Cancel, Save. It sticks to
 * the bottom of the screen while the form scrolls, so Save is one tap away
 * wherever the reader is in a long form, and it carries the home-indicator
 * padding when it is the bottom of a phone's screen.
 *
 * Put it LAST, as a direct child of the form (or of the Modal itself): it
 * spans the panel by undoing the body's padding, which only works from there.
 * A `<p>` among the children is treated as the save error — a line of its own
 * above the buttons on a phone, beside them on a wider screen.
 */
export function ModalFooter({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      data-modal-footer
      className={cn(
        // z-20 keeps the fields scrolling underneath it; an open picker
        // (z-50, same stacking context) still opens over it. The negative
        // margins are the body's own padding (the panel's variables) undone.
        "sticky bottom-0 z-20 -mx-(--modal-px) -mb-(--modal-pb) mt-2 flex flex-wrap items-center justify-end gap-2 border-t border-border bg-card px-(--modal-px) pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]",
        "rounded-b-[calc(0.75rem-1px)] group-data-[sheet]/modal:max-sm:mt-auto group-data-[sheet]/modal:max-sm:rounded-none",
        // Half the bar each on a phone: two targets a thumb cannot miss.
        "max-sm:[&>a]:flex-1 max-sm:[&>button]:flex-1",
        "[&>p]:min-w-0 [&>p]:basis-full [&>p]:text-sm sm:[&>p]:mr-auto sm:[&>p]:flex-1 sm:[&>p]:basis-0",
        className
      )}
    >
      {children}
    </div>
  );
}
