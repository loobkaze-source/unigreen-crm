"use client";

import { useEffect, useState, type ImgHTMLAttributes } from "react";
import { cn } from "@/lib/utils";

/**
 * Site photos are always shown standing up (portrait).
 *
 * A photo taken with the phone held upright is stored by the camera on its
 * side, with a note (EXIF) saying which way to turn it. Some photos reach us
 * with that note lost, and then they lie on their side. Which way is lost with
 * it, so a photo wider than it is tall is turned a quarter clockwise: the way a
 * phone held upright stores its pictures, so the usual case comes out right.
 *
 * Only the picture on screen and on paper is turned; the file is never
 * rewritten, so a stamped photo still matches its seal.
 */

const done = new Map<string, Promise<string>>();
const pending = new Set<Promise<string>>();

async function turn(url: string, maxEdge: number): Promise<string> {
  try {
    const res = await fetch(url);
    if (!res.ok) return url;
    const bitmap = await createImageBitmap(await res.blob(), { imageOrientation: "from-image" });
    const { width, height } = bitmap;
    if (width <= height) {
      bitmap.close();
      return url;
    }
    const scale = Math.min(1, maxEdge / width);
    const w = Math.round(width * scale);
    const h = Math.round(height * scale);
    const canvas = document.createElement("canvas");
    canvas.width = h;
    canvas.height = w;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      bitmap.close();
      return url;
    }
    ctx.imageSmoothingQuality = "high";
    // A quarter clockwise: the old top edge becomes the right-hand side.
    ctx.translate(h, 0);
    ctx.rotate(Math.PI / 2);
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
export function uprightUrl(url: string, maxEdge = 4096): Promise<string> {
  const key = `${maxEdge}|${url}`;
  let p = done.get(key);
  if (!p) {
    p = turn(url, maxEdge);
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
export function useUpright(url: string | null, maxEdge?: number): string | null {
  const [ready, setReady] = useState<{ url: string; src: string } | null>(null);
  useEffect(() => {
    if (!url) return;
    let live = true;
    uprightUrl(url, maxEdge).then((src) => {
      if (live) setReady({ url, src });
    });
    return () => {
      live = false;
    };
  }, [url, maxEdge]);
  return url && ready?.url === url ? ready.src : null;
}

/** A plain <img> of a site photo, standing up. Empty until it is ready. */
export function UprightImg({
  src,
  maxEdge,
  alt,
  ...rest
}: Omit<ImgHTMLAttributes<HTMLImageElement>, "src"> & { src: string; maxEdge?: number }) {
  const shown = useUpright(src, maxEdge);
  if (!shown) return <span aria-hidden className={cn("block", rest.className)} style={rest.style} />;
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={shown} alt={alt} {...rest} />;
}
