/**
 * The fingerprint of a stamped photo, to tell later whether it was edited.
 *
 * The photo stays on the technician's phone, so the server keeps two things
 * to check a copy against:
 *
 *  - the SHA-256 of the file: any change at all shows, but so does LINE
 *    compressing it on the way, which is not an edit;
 *  - the brightness of the picture over a grid of small squares: compression
 *    and resizing barely move these, painting over something does, and the
 *    squares that moved say where.
 *
 * Used by the camera, the server and the check page, so nothing in here may
 * reach for the DOM when it is imported.
 */

/** Squares across the short edge: about 25px each on a 1,200px photo. */
const ACROSS = 48;
/** The longest edge of a stamped picture (see image.ts). */
export const MAX_EDGE = 1600;
/**
 * How far a square's brightness (0–255) may drift before it counts as changed.
 * Sending a photo on moves it by a few; see the note on limits in HANDOFF.md.
 */
export const CELL_TOLERANCE = 10;

/** What the camera hands over at the shutter: its size and its squares, base64. */
export type PictureCells = { w: number; h: number; cells: string };

/** The size a camera frame is kept at. */
export function pictureSize(w: number, h: number) {
  const scale = Math.min(1, MAX_EDGE / Math.max(w, h));
  return { w: Math.round(w * scale), h: Math.round(h * scale) };
}

export function gridSize(w: number, h: number) {
  const cell = Math.min(w, h) / ACROSS;
  return { cols: Math.round(w / cell), rows: Math.round(h / cell) };
}

/** Average brightness of each square, row by row. `rgba` is w × h pixels. */
export function measureCells(rgba: Uint8ClampedArray, w: number, h: number): Uint8Array {
  const { cols, rows } = gridSize(w, h);
  const sum = new Float64Array(cols * rows);
  const count = new Uint32Array(cols * rows);
  for (let y = 0; y < h; y++) {
    const row = Math.floor((y * rows) / h) * cols;
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const c = row + Math.floor((x * cols) / w);
      sum[c] += 0.299 * rgba[i] + 0.587 * rgba[i + 1] + 0.114 * rgba[i + 2];
      count[c]++;
    }
  }
  return Uint8Array.from(sum, (s, i) => Math.round(s / count[i]));
}

export const encodeCells = (cells: Uint8Array) => btoa(String.fromCharCode(...cells));
export const decodeCells = (text: string) =>
  Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

/** Whether what a phone sent has the shape of a real measurement. */
export function validPicture(p: PictureCells): boolean {
  if (![p?.w, p?.h].every((n) => Number.isInteger(n) && n >= ACROSS && n <= MAX_EDGE)) return false;
  if (typeof p.cells !== "string" || !/^[A-Za-z0-9+/]+={0,2}$/.test(p.cells)) return false;
  const { cols, rows } = gridSize(p.w, p.h);
  return p.cells.length === Math.ceil((cols * rows) / 3) * 4;
}

/** The squares whose brightness moved by more than compression explains. */
export function changedCells(before: Uint8Array, after: Uint8Array): number[] {
  const out: number[] = [];
  before.forEach((v, i) => {
    if (Math.abs(v - after[i]) > CELL_TOLERANCE) out.push(i);
  });
  return out;
}

export async function sha256Hex(file: Blob): Promise<string> {
  const hash = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
  return Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, "0")).join("");
}
