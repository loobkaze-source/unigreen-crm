"use client";

import * as React from "react";
import { Eraser, Loader2, Pencil, X } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Ink colour. Blue, because that is what a signature is signed in and what
 * tells a signed original from a photocopy of one — deep enough that it still
 * reads as a signature when the report comes off a black-and-white printer.
 */
const INK = "#1e40af";
/** Pen width on screen, in CSS pixels. */
const PEN = 2.5;

type Pt = { x: number; y: number };

/**
 * What has been signed, kept as the strokes themselves rather than as pixels.
 *
 * A canvas loses its picture whenever its size is set — a turn of the phone, a
 * browser bar sliding away — and iOS may drop it while the tab sits in the
 * background. Strokes can be drawn again at any size, as often as it takes, so
 * none of that can blank a customer's signature or smear it.
 *
 * `w` × `h` is the sheet the strokes were written on, in CSS pixels. `scale`,
 * `dx` and `dy` are how that sheet sits inside the canvas right now: 1, 0, 0
 * unless the canvas has changed size since the first stroke.
 */
type Sheet = {
  w: number;
  h: number;
  strokes: Pt[][];
  scale: number;
  dx: number;
  dy: number;
  /** The one finger (or pen, or mouse) that is writing, if any. */
  pointer: number | null;
};

const blankSheet = (): Sheet => ({ w: 0, h: 0, strokes: [], scale: 1, dx: 0, dy: 0, pointer: null });

/** One segment of a stroke. Equal ends still leave a dot: a tap is a mark. */
function line(ctx: CanvasRenderingContext2D, a: Pt, b: Pt) {
  ctx.beginPath();
  ctx.moveTo(a.x, a.y);
  ctx.lineTo(a.x === b.x && a.y === b.y ? b.x + 0.01 : b.x, b.y);
  ctx.stroke();
}

/**
 * Size the canvas to the box it is shown in, at device resolution, and draw
 * the sheet into it: white paper, then every stroke, fitted whole and centred
 * with its proportions kept. Safe to call at any moment, any number of times.
 */
function paint(c: HTMLCanvasElement, sheet: Sheet) {
  const w = c.clientWidth;
  const h = c.clientHeight;
  if (!w || !h) return;
  const dpr = window.devicePixelRatio || 1;
  const pw = Math.round(w * dpr);
  const ph = Math.round(h * dpr);
  if (c.width !== pw) c.width = pw;
  if (c.height !== ph) c.height = ph;
  const ctx = c.getContext("2d");
  if (!ctx) return;

  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, pw, ph);

  // An unmarked sheet is simply the size of the canvas.
  if (sheet.strokes.length === 0) {
    sheet.w = w;
    sheet.h = h;
  }
  sheet.scale = Math.min(w / sheet.w, h / sheet.h);
  sheet.dx = (w - sheet.w * sheet.scale) / 2;
  sheet.dy = (h - sheet.h * sheet.scale) / 2;

  // From here on the context is addressed in sheet coordinates.
  const k = dpr * sheet.scale;
  ctx.setTransform(k, 0, 0, k, dpr * sheet.dx, dpr * sheet.dy);
  ctx.lineWidth = PEN / sheet.scale;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.strokeStyle = INK;
  for (const stroke of sheet.strokes) {
    if (stroke.length === 1) line(ctx, stroke[0], stroke[0]);
    for (let i = 1; i < stroke.length; i++) line(ctx, stroke[i - 1], stroke[i]);
  }
}

/**
 * Make the sheet the canvas as it stands, before anything new is written on
 * it. A sheet shown scaled (the phone was turned after the first strokes)
 * would otherwise take new ink outside its own edges, and lose it on the way
 * back.
 */
function settle(c: HTMLCanvasElement, sheet: Sheet) {
  const asShown = sheet.scale === 1 && sheet.dx === 0 && sheet.dy === 0;
  if (asShown && sheet.strokes.length > 0) return;
  for (const stroke of sheet.strokes) {
    for (const p of stroke) {
      p.x = p.x * sheet.scale + sheet.dx;
      p.y = p.y * sheet.scale + sheet.dy;
    }
  }
  sheet.w = c.clientWidth;
  sheet.h = c.clientHeight;
  paint(c, sheet);
}

function subscribeScreen(onChange: () => void) {
  // Not in every browser this app still meets (iOS before 16.4).
  const orientation: ScreenOrientation | undefined = window.screen.orientation;
  window.addEventListener("resize", onChange);
  window.addEventListener("orientationchange", onChange);
  orientation?.addEventListener("change", onChange);
  return () => {
    window.removeEventListener("resize", onChange);
    window.removeEventListener("orientationchange", onChange);
    orientation?.removeEventListener("change", onChange);
  };
}

/**
 * Whether the pad should lie on its side: a phone, held upright.
 *
 * Which way up is asked of the screen, not of the window, where it can be: the
 * keyboard shrinks the window in some browsers, and typing the signer's name
 * must not turn the pad round. (Never by comparing the screen's width and
 * height — iOS does not swap them when the phone is turned.) The short side
 * keeps a tablet upright, which is wide enough to sign across as it is, and
 * the pointer keeps a desktop window that happens to be tall and narrow from
 * showing a mouse user a sideways pad.
 */
function phoneHeldUpright() {
  const type = (window.screen.orientation as ScreenOrientation | undefined)?.type;
  const portrait = type ? type.startsWith("portrait") : window.innerHeight > window.innerWidth;
  return (
    portrait &&
    Math.min(window.innerWidth, window.innerHeight) < 600 &&
    window.matchMedia("(any-pointer: coarse)").matches
  );
}

/**
 * Take the pad's own entry back off the history stack, now that the pad shut
 * some other way than the back gesture.
 *
 * The router must not hear this step back. It answers every one by restoring
 * the page, and a restore throws away a refresh still in flight — the very
 * refresh that shows the signature just saved. Nothing about the page changes
 * between the two entries, so there is nothing for it to do. A capturing
 * listener on the window runs ahead of the router's own.
 */
function dropHistoryEntry(href: string) {
  let giveUp = 0;
  const swallow = (e: PopStateEvent) => {
    window.clearTimeout(giveUp);
    if (window.location.href === href) e.stopImmediatePropagation();
  };
  window.addEventListener("popstate", swallow, { capture: true, once: true });
  // If the step back never arrives, do not lie in wait for someone else's.
  giveUp = window.setTimeout(() => window.removeEventListener("popstate", swallow, true), 1000);
  window.history.back();
}

/**
 * The pad the customer signs a job off on, on the technician's phone.
 *
 * A signature is written along its long axis, and a phone is held the short way
 * round, so on an upright phone the whole pad is turned a quarter turn rather
 * than asking anyone to rotate the handset — the technician passes the phone
 * over already the right way up for signing. Turning the phone for real makes
 * the screen landscape, and then the pad simply stops rotating itself. On a
 * tablet or a desktop it is a sheet in the middle of the screen: wide enough
 * to sign across, and not so wide the signature is a scribble in one corner.
 */
export function SignaturePad({
  open,
  onClose,
  onSave,
  subtitle,
  defaultName = "",
}: {
  open: boolean;
  onClose: () => void;
  /** Called with the drawing and the name typed under it. */
  onSave: (png: Blob, signedBy: string) => Promise<void> | void;
  /** What is being signed for — shown small, so the signer knows. */
  subtitle?: string;
  defaultName?: string;
}) {
  const canvasRef = React.useRef<HTMLCanvasElement>(null);
  const sheetRef = React.useRef<Sheet>(blankSheet());
  /** Mirrors "the sheet has strokes on it", for the hint and the buttons. */
  const [inked, setInked] = React.useState(false);
  const [name, setName] = React.useState(defaultName);
  const [saving, setSaving] = React.useState(false);
  const [editingName, setEditingName] = React.useState(false);

  // Read the orientation rather than store it: an effect that setState on every
  // resize would re-render the tree twice for one turn of the wrist.
  const rotated = React.useSyncExternalStore(subscribeScreen, phoneHeldUpright, () => false);
  // The name is typed in a layer of its own only while the pad lies on its side.
  const nameLayer = rotated && editingName;

  // Opening starts a blank sheet; closing lets the next one start blank too.
  const [wasOpen, setWasOpen] = React.useState(open);
  if (wasOpen !== open) {
    setWasOpen(open);
    setInked(false);
    setSaving(false);
    setEditingName(false);
    setName(defaultName);
  }

  // Effect events: the listeners below are set up once per opening and still
  // read the latest state, instead of being rebuilt on every keystroke.
  const onEscape = React.useEffectEvent(() => {
    if (nameLayer) setEditingName(false);
    else if (!saving) onClose();
  });
  /** The phone's back gesture. Says whether the pad let itself be closed. */
  const onBack = React.useEffectEvent(() => {
    // Shut while the drawing is going up and it lands in storage with nothing
    // pointing at it, and the customer is asked to sign twice.
    if (saving) return false;
    if (nameLayer) {
      setEditingName(false);
      return false;
    }
    onClose();
    return true;
  });

  /**
   * A blank sheet, and from then on the canvas kept in step with its box. The
   * box moves when the phone is turned, when a browser bar or the keyboard
   * comes and goes, when a window is dragged — and the events that announce
   * those arrive in no fixed order, so the box itself is what is watched.
   */
  React.useEffect(() => {
    const c = canvasRef.current;
    if (!open || !c) return;
    const sheet = sheetRef.current;
    sheet.strokes = [];
    sheet.pointer = null;
    const repaint = () => paint(c, sheet);
    repaint();
    const box = new ResizeObserver(repaint);
    box.observe(c);
    // Back from the background, where iOS may have thrown the picture away.
    document.addEventListener("visibilitychange", repaint);
    return () => {
      box.disconnect();
      document.removeEventListener("visibilitychange", repaint);
    };
  }, [open]);

  React.useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onEscape();
    };
    document.addEventListener("keydown", onKey);
    // The page behind must not scroll: a browser bar that slides away with it
    // changes the size of the pad under the customer's finger.
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [open]);

  /**
   * The back gesture closes the pad instead of leaving the page — on Android
   * it is how a full-screen layer is dismissed, and leaving would take the
   * signature with it. The pad puts an entry of its own on the history stack
   * for the gesture to consume, and takes it off again if it is closed any
   * other way.
   */
  React.useEffect(() => {
    if (!open) return;
    const href = window.location.href;
    const push = () => window.history.pushState({ signaturePad: true }, "");
    push();
    let entry = true;
    const onPop = (e: PopStateEvent) => {
      // Somewhere else altogether: a real navigation, and the router's to handle.
      if (window.location.href !== href) {
        entry = false;
        return;
      }
      // Same page, one entry down — nothing for the router to restore.
      e.stopImmediatePropagation();
      if (onBack()) entry = false;
      else push();
    };
    window.addEventListener("popstate", onPop, true);
    return () => {
      window.removeEventListener("popstate", onPop, true);
      if (entry && window.location.href === href) dropHistoryEntry(href);
    };
  }, [open]);

  if (!open) return null;

  /**
   * Where a touch landed, in the sheet's own coordinates.
   *
   * When the pad is turned a quarter turn, its bounding box on screen is the
   * canvas laid on its side: what the finger moves down the screen is x across
   * the canvas, and what it moves left is y down it.
   */
  function point(e: React.PointerEvent<HTMLCanvasElement>): Pt {
    const c = e.currentTarget;
    const r = c.getBoundingClientRect();
    const sheet = sheetRef.current;
    // The box includes the dashed border; the drawing surface starts inside it.
    const x = (rotated ? e.clientY - r.top : e.clientX - r.left) - c.clientLeft;
    const y = (rotated ? r.right - e.clientX : e.clientY - r.top) - c.clientTop;
    return { x: (x - sheet.dx) / sheet.scale, y: (y - sheet.dy) / sheet.scale };
  }

  function start(e: React.PointerEvent<HTMLCanvasElement>) {
    const c = e.currentTarget;
    const sheet = sheetRef.current;
    // One writer at a time. A second touch — the palm, or the thumb of the hand
    // holding the phone — would otherwise drag a line across the signature.
    // (A writer the canvas no longer holds has gone without saying so, and
    // must not leave the pad dead.)
    if (sheet.pointer !== null && c.hasPointerCapture(sheet.pointer)) return;
    if (saving || (e.pointerType === "mouse" && e.button !== 0)) return;
    settle(c, sheet);
    const ctx = c.getContext("2d");
    if (!ctx) return;
    c.setPointerCapture(e.pointerId);
    sheet.pointer = e.pointerId;
    const p = point(e);
    sheet.strokes.push([p]);
    line(ctx, p, p);
    setInked(true);
  }
  function move(e: React.PointerEvent<HTMLCanvasElement>) {
    const sheet = sheetRef.current;
    if (e.pointerId !== sheet.pointer) return;
    const ctx = e.currentTarget.getContext("2d");
    // No stroke to add to: the sheet was wiped with the finger still down.
    const stroke = sheet.strokes[sheet.strokes.length - 1];
    if (!ctx || !stroke) return;
    const p = point(e);
    line(ctx, stroke[stroke.length - 1], p);
    stroke.push(p);
  }
  /** Lifted, cancelled by the system, or lost: either way the pen is free again. */
  function end(e: React.PointerEvent<HTMLCanvasElement>) {
    const sheet = sheetRef.current;
    if (e.pointerId === sheet.pointer) sheet.pointer = null;
  }

  function clear() {
    const c = canvasRef.current;
    if (!c) return;
    sheetRef.current.strokes = [];
    paint(c, sheetRef.current);
    setInked(false);
  }

  async function save() {
    const c = canvasRef.current;
    const sheet = sheetRef.current;
    if (!c || saving) return;
    // Never a blank sheet, whatever the button thought.
    if (sheet.strokes.length === 0) return setInked(false);
    setSaving(true);
    // try/finally: if onSave throws (network drop on site), the button must
    // not stay stuck on "กำลังบันทึก…" with the pad unusable.
    try {
      // Drawn afresh, so the file is the strokes and not whatever the canvas
      // happens to be holding.
      paint(c, sheet);
      const blob = await new Promise<Blob | null>((res) => c.toBlob(res, "image/png"));
      if (!blob) return;
      await onSave(blob, name);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="ลายเซ็นลูกค้า"
      // touch-none: a drag that starts on the header or the footer must not
      // scroll, or pull to refresh, the page underneath mid-signature.
      className="fixed inset-0 z-[60] flex touch-none items-center justify-center overflow-hidden bg-slate-900"
    >
      <div
        className={cn(
          "flex flex-col bg-card text-card-foreground",
          rotated
            ? "sig-portrait absolute left-0 top-0"
            : // Upright it fills a phone lying on its side and stops growing
              // there: on a bigger screen the same sheet floats in the middle.
              "sig-landscape relative max-h-[28rem] max-w-[56rem] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] pt-[env(safe-area-inset-top)] [@media(min-height:30rem)]:overflow-hidden [@media(min-height:30rem)]:rounded-xl"
        )}
        style={
          rotated
            ? {
                transform: "rotate(90deg) translateY(-100%)",
                transformOrigin: "top left",
                // Turned, the pad's left end is the top of the screen (the
                // notch) and its right end the bottom (the home indicator).
                paddingLeft: "env(safe-area-inset-top)",
                paddingRight: "env(safe-area-inset-bottom)",
                paddingTop: "env(safe-area-inset-right)",
                paddingBottom: "env(safe-area-inset-left)",
              }
            : undefined
        }
      >
        <div className="flex items-center gap-2 border-b border-border py-1 pl-4 pr-2">
          <div className="min-w-0 flex-1">
            <div className="truncate text-sm font-semibold">ลายเซ็นลูกค้า</div>
            {subtitle ? (
              <div className="truncate text-xs text-muted-foreground">{subtitle}</div>
            ) : null}
          </div>
          {rotated ? (
            // The keyboard does not turn with the pad: typed in place, the name
            // would be read sideways with the keys over the pad's buttons. So
            // here it is a button, and the typing happens the right way up.
            <button
              type="button"
              onClick={() => setEditingName(true)}
              disabled={saving}
              aria-label="แก้ไขชื่อผู้เซ็น"
              className="inline-flex h-(--control-h) min-w-0 max-w-[45%] shrink-0 items-center gap-2 rounded-md border border-input bg-background px-3 text-sm hover:bg-muted active:bg-muted/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-40"
            >
              <span className={cn("truncate", !name && "text-muted-foreground")}>
                {name || "ชื่อผู้เซ็น"}
              </span>
              <Pencil className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
            </button>
          ) : (
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="ชื่อผู้เซ็น"
              aria-label="ชื่อผู้เซ็น"
              autoComplete="off"
              enterKeyHint="done"
              className="h-(--control-h) w-40 min-w-0 shrink rounded-md border border-input bg-background px-3 text-sm placeholder:text-muted-foreground focus-visible:border-ring focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:w-56"
            />
          )}
          <button
            type="button"
            onClick={onClose}
            // Not while the drawing is going up — see the back gesture above.
            disabled={saving}
            aria-label="ปิด"
            title="ปิด"
            className="inline-flex h-(--control-h) w-(--control-h) shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground active:bg-muted/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-40"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="relative min-h-0 flex-1 p-2">
          {/* The sheet is white in both themes — it is paper, and the PNG is
              printed on paper — so what sits on it takes its colours from
              the paper and not from the theme. */}
          <canvas
            ref={canvasRef}
            onPointerDown={start}
            onPointerMove={move}
            onPointerUp={end}
            onPointerCancel={end}
            onLostPointerCapture={end}
            className="h-full w-full touch-none rounded-lg border border-dashed border-slate-400 bg-white"
          />
          {inked ? null : (
            <span className="pointer-events-none absolute inset-0 flex items-center justify-center text-sm text-slate-500">
              เซ็นชื่อในกรอบนี้
            </span>
          )}
        </div>

        <div className="flex items-center gap-2 border-t border-border px-4 py-1.5">
          <button
            type="button"
            onClick={clear}
            disabled={!inked || saving}
            className="inline-flex h-(--control-h) items-center gap-1.5 rounded-md border border-border px-3 text-sm font-medium text-muted-foreground hover:bg-muted hover:text-foreground active:bg-muted/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-40"
          >
            <Eraser className="h-4 w-4" /> ล้าง
          </button>
          <div className="flex-1" />
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="inline-flex h-(--control-h) items-center rounded-md border border-border px-4 text-sm font-medium hover:bg-muted active:bg-muted/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-40"
          >
            ยกเลิก
          </button>
          <button
            type="button"
            onClick={save}
            disabled={!inked || saving}
            className="inline-flex h-(--control-h) items-center gap-1.5 whitespace-nowrap rounded-md bg-primary px-5 text-sm font-semibold text-primary-foreground hover:bg-primary/90 active:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card disabled:pointer-events-none disabled:opacity-40"
          >
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            {saving ? "กำลังบันทึก…" : "บันทึกลายเซ็น"}
          </button>
        </div>
      </div>

      {nameLayer ? (
        <div className="absolute inset-0 z-10 bg-slate-900/60" onClick={() => setEditingName(false)}>
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={(e) => {
              e.preventDefault();
              setEditingName(false);
            }}
            className="flex items-end gap-2 border-b border-border bg-card px-3 pb-3 pt-[max(0.75rem,env(safe-area-inset-top))] text-card-foreground shadow-lg"
          >
            <label className="min-w-0 flex-1 text-xs text-muted-foreground">
              ชื่อผู้เซ็น
              {/* autoFocus on purpose: this layer exists because someone asked
                  to type, so the keyboard is what they are waiting for. */}
              <input
                autoFocus
                value={name}
                onChange={(e) => setName(e.target.value)}
                autoComplete="off"
                enterKeyHint="done"
                className="mt-1 block h-11 w-full rounded-md border border-input bg-background px-3 text-base text-foreground focus-visible:border-ring focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
            </label>
            <button
              type="submit"
              className="inline-flex h-11 shrink-0 items-center rounded-md bg-primary px-5 text-sm font-semibold text-primary-foreground hover:bg-primary/90 active:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card"
            >
              ตกลง
            </button>
          </form>
        </div>
      ) : null}
    </div>
  );
}
