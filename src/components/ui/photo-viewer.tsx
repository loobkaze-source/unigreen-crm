"use client";

import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import Image from "next/image";
import { ChevronLeft, ChevronRight, ExternalLink, RotateCw, X, ZoomIn, ZoomOut } from "lucide-react";
import { cn } from "@/lib/utils";
import { useUpright } from "@/components/ui/upright-img";

export type ViewerPhoto = {
  id: string;
  url: string;
  caption?: string | null;
  /** Extra quarter turns clockwise, as the ↻ on the photo set them. */
  rotation?: number | null;
};

/** How much bigger a tap makes the photo. Enough to read a nameplate. */
const ZOOM = 2.5;

/** The round-cornered square every control in the top bar is. */
const BAR_BUTTON =
  "inline-flex h-11 w-11 items-center justify-center rounded-md hover:bg-white/10 active:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70";

function subscribePageZoom(onChange: () => void) {
  const vv = window.visualViewport;
  vv?.addEventListener("resize", onChange);
  return () => vv?.removeEventListener("resize", onChange);
}
/** Whether the page itself is pinched in (a hair of tolerance for rounding). */
const pageIsZoomed = () => (window.visualViewport?.scale ?? 1) > 1.01;

/**
 * Full-screen photo viewer. Thumbnails elsewhere are cropped squares, which is
 * no use for reading a fault photo on a phone — this shows the whole frame,
 * with swipe-sized arrows and the usual ways out (backdrop, ✕, ปิด, Escape).
 *
 * A photo of a nameplate or a serial number has to be read, so this is one of
 * the few places that can be enlarged: a tap (or the magnifier) blows the photo
 * up and a finger drags it about, and pinching — off everywhere else in the
 * app, see globals.css — is let back in while the viewer is up.
 */
export function PhotoViewer({
  photos,
  index,
  onClose,
  onIndexChange,
  onRotate,
}: {
  photos: ViewerPhoto[];
  /** Index into `photos`, or null when closed. */
  index: number | null;
  onClose: () => void;
  onIndexChange: (next: number) => void;
  /** Turns the photo at this index a quarter clockwise; no button without it. */
  onRotate?: (index: number) => void;
}) {
  const open = index !== null && index >= 0 && index < photos.length;

  // Which photo is blown up, rather than a plain yes/no: when the page moves
  // the index on its own, the photo it lands on is shown at fit-to-screen.
  // `width` is how wide it is drawn while enlarged, in CSS pixels.
  const [zoom, setZoom] = useState<{ index: number; width: number } | null>(null);
  const zoomWidth = open && zoom !== null && zoom.index === index ? zoom.width : null;
  const zoomed = zoomWidth !== null;
  // Width over height of the file on screen, read off it when it arrives. Kept
  // from one photo to the next on purpose: the old photo stays up until the
  // new file has loaded, and it is the old one's shape the box must hold.
  const [ratio, setRatio] = useState<number | null>(null);
  const [wasOpen, setWasOpen] = useState(open);
  if (wasOpen !== open) {
    setWasOpen(open);
    setZoom(null);
    setRatio(null);
  }

  const stageRef = useRef<HTMLDivElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  /** The spot that was tapped, as fractions of the photo, to stay under the finger. */
  const focus = useRef({ x: 0.5, y: 0.5 });

  const pageZoomed = useSyncExternalStore(subscribePageZoom, pageIsZoomed, () => false);
  // Shown standing up; nothing until that is worked out, rather than a flash
  // of it on its side.
  const shownUrl = useUpright(
    open ? photos[index].url : null,
    undefined,
    open ? (photos[index].rotation ?? 0) : 0
  );

  function step(delta: number) {
    if (index === null) return;
    const next = (index + delta + photos.length) % photos.length;
    // Or stepping away and back (the arrow keys work while enlarged) would
    // find this photo still blown up, centred on a tap long forgotten.
    setZoom(null);
    onIndexChange(next);
  }

  function toggleZoom(at?: { x: number; y: number }) {
    const img = imgRef.current;
    if (zoomed || index === null || !img) return setZoom(null);
    // Nothing to enlarge until the file is here, and no size to enlarge from.
    if (!img.naturalWidth) return;
    focus.current = at ?? { x: 0.5, y: 0.5 };
    // Times the size the photo is shown at, not times the screen: an upright
    // photo on a wide screen is a narrow strip of it, and a multiple of the
    // screen would blow that up far past what the file holds.
    setZoom({ index, width: Math.round(img.getBoundingClientRect().width * ZOOM) });
  }

  // Before paint, so the enlarged photo never shows its top-left corner first.
  useLayoutEffect(() => {
    const stage = stageRef.current;
    if (!zoomed || !stage) return;
    stage.scrollLeft = focus.current.x * stage.scrollWidth - stage.clientWidth / 2;
    stage.scrollTop = focus.current.y * stage.scrollHeight - stage.clientHeight / 2;
  }, [zoomed]);

  // Effect event: the listener reads the latest index/handlers without the
  // effect re-registering (and re-writing body overflow) on every photo step.
  const onKeyDown = useEffectEvent((e: KeyboardEvent) => {
    if (e.key === "Escape") onClose();
    if (e.key === "ArrowRight") step(1);
    if (e.key === "ArrowLeft") step(-1);
  });

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => onKeyDown(e);
    window.addEventListener("keydown", onKey);
    // Stop the page behind from scrolling while the viewer is up.
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [open]);

  if (!open) {
    // Closed with the page still pinched in. Pinching is off out here, and
    // there is no asking a browser to zoom back out — so it stays allowed
    // until the page has been pinched back to its real size.
    return pageZoomed ? <span hidden data-allow-zoom /> : null;
  }
  const photo = photos[index];

  return (
    <div
      // Lets two fingers zoom again while this is on screen (see globals.css).
      // touch-manipulation keeps that to the pinch: a double tap must not zoom
      // the page as well, on top of the tap that already enlarges the photo.
      data-allow-zoom
      className="fixed inset-0 z-50 flex touch-manipulation flex-col bg-black/95"
      role="dialog"
      aria-modal="true"
      aria-label="ดูรูป"
    >
      <div className="flex items-center justify-between gap-2 pb-1 pl-[max(1rem,env(safe-area-inset-left))] pr-[max(0.5rem,env(safe-area-inset-right))] pt-[max(0.5rem,env(safe-area-inset-top))] text-white">
        <span className="whitespace-nowrap text-sm tabular-nums text-white/70">
          {index + 1} / {photos.length}
        </span>
        <div className="flex items-center gap-1">
          {onRotate ? (
            <button
              type="button"
              onClick={() => {
                setZoom(null);
                setRatio(null);
                onRotate(index);
              }}
              className={BAR_BUTTON}
              aria-label="หมุนรูป"
              title="หมุนรูป"
            >
              <RotateCw className="h-5 w-5" />
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => toggleZoom()}
            className={BAR_BUTTON}
            aria-label={zoomed ? "ย่อรูป" : "ขยายรูป"}
            title={zoomed ? "ย่อรูป" : "ขยายรูป"}
          >
            {zoomed ? <ZoomOut className="h-5 w-5" /> : <ZoomIn className="h-5 w-5" />}
          </button>
          {/* Escape hatch: the original file, for saving or sending on. */}
          <a
            href={photo.url}
            target="_blank"
            rel="noreferrer"
            className={BAR_BUTTON}
            aria-label="เปิดไฟล์ต้นฉบับ"
            title="เปิดไฟล์ต้นฉบับ"
          >
            <ExternalLink className="h-5 w-5" />
          </a>
          <button type="button" onClick={onClose} className={BAR_BUTTON} aria-label="ปิด" title="ปิด">
            <X className="h-6 w-6" />
          </button>
        </div>
      </div>

      {/*
        Tapping the backdrop closes; the image itself does not. For that to be
        true the image's box has to be the picture and nothing more, so it is
        sized by its own proportions inside a one-cell grid (the fixed track is
        what gives max-height something definite to be a percentage of) rather
        than stretched over the stage and letterboxed.

        Left to its own size it would only ever shrink to fit: a file smaller
        than the screen's pixels (every photo, on a sharp laptop screen) would
        sit small in the middle. So once the file's proportions are known the
        width is worked out from the stage, which is a size container for the
        cqw/cqh units to measure. Where those are not understood the width is
        dropped and the image falls back to its own size.

        Enlarged, the stage turns into a plain scroller: a centring layout
        would put the top and left of an overflowing photo out of reach.
      */}
      <div
        ref={stageRef}
        onClick={zoomed ? () => setZoom(null) : onClose}
        className={cn(
          "relative min-h-0 flex-1",
          zoomed
            ? "overflow-auto overscroll-contain"
            : "grid grid-cols-[minmax(0,1fr)] grid-rows-[minmax(0,1fr)] place-items-center overflow-hidden p-2 [container-type:size]"
        )}
      >
        {shownUrl ? <Image
          key={shownUrl}
          ref={imgRef}
          src={shownUrl}
          alt={photo.caption || "รูปหน้างาน"}
          // The real proportions are not known here; these only stand in until
          // the file arrives, and width/height auto hand over to the file's own.
          width={1600}
          height={1200}
          // It is the whole of what was asked for, and it has no box of its
          // own to be "scrolled into view" before the file arrives.
          loading="eager"
          // The optimiser may only fetch public files; a private one (chat) comes
          // by a signed link, straight from storage.
          unoptimized={shownUrl.includes("/object/sign/")}
          // Asks for a sharper file when enlarged, so there is more to read
          // and not just bigger pixels.
          sizes={zoomed ? `${zoomWidth}px` : "100vw"}
          draggable={false}
          className={cn(
            "h-auto select-none",
            zoomed
              ? // mx-auto: enlarged but still narrower than the stage, it
                // stays in the middle instead of jumping to the left edge.
                "mx-auto max-w-none cursor-zoom-out"
              : "max-h-full w-auto max-w-full cursor-zoom-in object-contain"
          )}
          style={
            zoomed
              ? { width: zoomWidth }
              : ratio
                ? { aspectRatio: ratio, width: `min(100cqw, calc(100cqh * ${ratio}))` }
                : undefined
          }
          onLoad={(e) => {
            const { naturalWidth, naturalHeight } = e.currentTarget;
            if (naturalWidth && naturalHeight) setRatio(naturalWidth / naturalHeight);
          }}
          onClick={(e) => {
            e.stopPropagation();
            const box = e.currentTarget.getBoundingClientRect();
            toggleZoom({
              x: (e.clientX - box.left) / box.width,
              y: (e.clientY - box.top) / box.height,
            });
          }}
        /> : null}

        {/* Out of the way while enlarged — they would sit on the photo and
            scroll off with it. */}
        {photos.length > 1 && !zoomed ? (
          <>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                step(-1);
              }}
              className="absolute left-[max(0.25rem,env(safe-area-inset-left))] top-1/2 -translate-y-1/2 rounded-full bg-black/50 p-3 text-white hover:bg-black/70 active:bg-black/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
              aria-label="รูปก่อนหน้า"
            >
              <ChevronLeft className="h-6 w-6" />
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                step(1);
              }}
              className="absolute right-[max(0.25rem,env(safe-area-inset-right))] top-1/2 -translate-y-1/2 rounded-full bg-black/50 p-3 text-white hover:bg-black/70 active:bg-black/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
              aria-label="รูปถัดไป"
            >
              <ChevronRight className="h-6 w-6" />
            </button>
          </>
        ) : null}
      </div>

      {/* The ✕ is in the corner a thumb reaches last; this one is where it
          already is. A portrait photo fills a portrait phone, so the backdrop
          alone is not a way out either. */}
      <div className="flex items-center gap-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] pt-2">
        {photo.caption ? (
          // Four lines' room, then it scrolls: a long caption is still read
          // to its end, and never pushes the photo off the screen.
          <p className="max-h-20 min-w-0 flex-1 overflow-y-auto overscroll-contain break-words text-sm text-white/90">
            {photo.caption}
          </p>
        ) : (
          <span className="flex-1" />
        )}
        <button
          type="button"
          onClick={onClose}
          className="inline-flex h-11 shrink-0 items-center rounded-full bg-white/10 px-6 text-sm font-medium text-white hover:bg-white/20 active:bg-white/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
        >
          ปิด
        </button>
      </div>
    </div>
  );
}
