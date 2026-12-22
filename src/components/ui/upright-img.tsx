"use client";

import { useEffect, useState, type ImgHTMLAttributes } from "react";
import { cn } from "@/lib/utils";

/**
 * A site photo shown turned by the ↻ on it: `turns` quarter turns clockwise.
 * With none it is shown exactly as it was uploaded.
 *
 * Only the picture on screen and on paper is turned; the file is never
 * rewritten, so a stamped photo still matches its seal.
 */

const done = new Map<string, Promise<string>>();
const pending = new Set<Promise<string>>();

async function turn(url: string, maxEdge: number, turns: number): Promise<string> {
  try {
    const res = await fetch(url);
    if (!res.ok) return url;
    const bitmap = await createImageBitmap(await res.blob(), { imageOrientation: "from-image" });
    const { width, height } = bitmap;
    const q = ((turns % 4) + 4) % 4;
    if (q === 0) {
      bitmap.close();
      return url;
    }
    const scale = Math.min(1, maxEdge / Math.max(width, height));
    const w = Math.round(width * scale);
    const h = Math.round(height * scale);
    const canvas = document.createElement("canvas");
    canvas.width = q % 2 ? h : w;
    canvas.height = q % 2 ? w : h;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      bitmap.close();
      return url;
    }
    ctx.imageSmoothingQuality = "high";
    // q quarters clockwise about the top-left, moved back onto the canvas.
    if (q === 1) ctx.translate(h, 0);
    else if (q === 2) ctx.translate(w, h);
    else ctx.translate(0, w);
    ctx.rotate((q * Math.PI) / 2);
    ctx.drawImage(bitmap, 0, 0, w, h);
    bitmap.close();
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", 0.9));
    return blob ? URL.createObjectURL(blob) : url;
  } catch {
    // Not readable here (no CORS, an odd format): shown as it is.
    return url;
  }
}

/** The address to show `url` at, standing up. Shared by every view of it. */
export function uprightUrl(url: string, maxEdge = 4096, turns = 0): Promise<string> {
  if (turns % 4 === 0) return Promise.resolve(url);
  const key = `${maxEdge}|${turns}|${url}`;
  let p = done.get(key);
  if (!p) {
    p = turn(url, maxEdge, turns);
    done.set(key, p);
    pending.add(p);
    const settle = () => pending.delete(p!);
    p.then(settle, settle);
  }
  return p;
}

/** Resolves once every photo being turned is ready, for print to wait on. */
export async function whenUpright(): Promise<void> {
  while (pending.size) await Promise.allSettled([...pending]);
}

/** `url` standing up, or null while it is being worked out (or no url). */
export function useUpright(url: string | null, maxEdge?: number, turns = 0): string | null {
  const [ready, setReady] = useState<{ key: string; src: string } | null>(null);
  const key = `${turns}|${url}`;
  useEffect(() => {
    if (!url || turns % 4 === 0) return;
    let live = true;
    uprightUrl(url, maxEdge, turns).then((src) => {
      if (live) setReady({ key: `${turns}|${url}`, src });
    });
    return () => {
      live = false;
    };
  }, [url, maxEdge, turns]);
  // Not turned: the photo as uploaded, with nothing to wait for.
  if (url && turns % 4 === 0) return url;
  return url && ready?.key === key ? ready.src : null;
}

/** A plain <img> of a site photo, standing up. Empty until it is ready. */
export function UprightImg({
  src,
  maxEdge,
  turns,
  alt,
  ...rest
}: Omit<ImgHTMLAttributes<HTMLImageElement>, "src"> & {
  src: string;
  maxEdge?: number;
  /** Extra quarter turns clockwise, as the ↻ on the photo set them. */
  turns?: number;
}) {
  const shown = useUpright(src, maxEdge, turns ?? 0);
  if (!shown) return <span aria-hidden className={cn("block", rest.className)} style={rest.style} />;
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={shown} alt={alt} {...rest} />;
}
