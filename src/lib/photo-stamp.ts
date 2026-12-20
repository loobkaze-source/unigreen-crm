import QRCode from "qrcode";
import { showCode } from "@/lib/photo-code";

/** Everything the stamp prints. The server decides all of it but the place. */
export type StampInfo = {
  code: string;
  /** What the QR opens. */
  url: string;
  /** Already in Bangkok time, DD-MM-YYYY HH:mm:ss. */
  takenAt: string;
  takenBy: string;
  lat: number | null;
  lng: number | null;
  accuracyM: number | null;
};

/** A step above shrinkImage's 0.82: the QR has to survive being sent on. */
const QUALITY = 0.86;

const LOGOS = ["/brand/stamp/uniwave.png", "/brand/stamp/unigreen.png", "/brand/stamp/delt.png"];

let logosLoading: Promise<HTMLImageElement[]> | null = null;
/** The three logos, fetched once. Called early, so the first shot needn't wait. */
export function loadStampLogos(): Promise<HTMLImageElement[]> {
  logosLoading ??= Promise.all(
    LOGOS.map(async (src) => {
      const img = new Image();
      img.src = src;
      await img.decode();
      return img;
    })
  ).catch((e) => {
    logosLoading = null; // so the next shot tries again
    throw e;
  });
  return logosLoading;
}

/** Cut to fit, with an ellipsis. */
function fit(ctx: CanvasRenderingContext2D, text: string, width: number) {
  if (ctx.measureText(text).width <= width) return text;
  // By grapheme, or a Thai vowel is cut off the consonant it sits on.
  const parts = Array.from(new Intl.Segmenter("th").segment(text), (s) => s.segment);
  while (parts.length && ctx.measureText(parts.join("") + "…").width > width) parts.pop();
  return parts.join("") + "…";
}

/**
 * Prints the stamp onto the photo, in place.
 *
 * It lies straight on the picture with nothing behind it: on a plain band of
 * its own, a time could be wiped and typed again without leaving a mark. Only
 * the QR keeps its white square, because a phone can't read one without it.
 *
 * Throws rather than leave a photo without it: an unstamped file taken for a
 * stamped one would be worse than none.
 */
export async function drawStamp(canvas: HTMLCanvasElement, info: StampInfo): Promise<void> {
  const logos = await loadStampLogos();
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("เครื่องนี้ประทับข้อมูลลงรูปไม่ได้");
  ctx.imageSmoothingQuality = "high";

  const { width: w, height: h } = canvas;
  // Everything is sized off the short edge, so upright and sideways shots
  // carry a stamp of the same size.
  const u = Math.min(w, h) / 100;
  const pad = 3 * u;

  const family = getComputedStyle(document.body).fontFamily;
  const font = (size: number, weight: number) => `${weight} ${Math.round(size)}px ${family}`;
  // Only the app's own font, the first in the list: asking for them all fails
  // on Android, where the fallback's Arial doesn't exist. A font that won't
  // load is no reason to lose the shot either; the phone's own prints as well.
  const [own] = family.split(",");
  await Promise.allSettled(
    [600, 700].map((n) => document.fonts.load(`${n} 20px ${own}`, "กA0"))
  );

  /** White with a dark edge, which reads on a bright wall and at night alike. */
  const print = (text: string, x: number, y: number, size: number) => {
    ctx.lineJoin = "round";
    ctx.lineWidth = Math.max(3, size * 0.2);
    ctx.strokeStyle = "#0b1220";
    ctx.strokeText(text, x, y);
    ctx.fillStyle = "#ffffff";
    ctx.fillText(text, x, y);
  };

  // The QR in the right corner, with the quiet zone it needs; its code above.
  const qr = QRCode.create(info.url, { errorCorrectionLevel: "M" });
  const modules = qr.modules.size;
  // Whole pixels per module, or the edges blur and a phone can't read it.
  const px = Math.max(3, Math.round((24 * u) / (modules + 8)));
  const qrSize = px * (modules + 8);
  const qx = Math.round(w - pad - qrSize);
  const qy = Math.round(h - pad - qrSize);
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(qx, qy, qrSize, qrSize);
  ctx.fillStyle = "#000000";
  for (let r = 0; r < modules; r++)
    for (let c = 0; c < modules; c++)
      if (qr.modules.get(r, c)) ctx.fillRect(qx + (c + 4) * px, qy + (r + 4) * px, px, px);
  ctx.textBaseline = "middle";
  ctx.textAlign = "center";
  ctx.font = font(2.7 * u, 700);
  print(showCode(info.code), qx + qrSize / 2, qy - 2.4 * u, 2.7 * u);

  const left = pad;
  const room = qx - pad - left;
  const place =
    info.lat !== null && info.lng !== null
      ? `${info.lat.toFixed(6)}, ${info.lng.toFixed(6)}${
          info.accuracyM !== null ? ` (±${Math.round(info.accuracyM)} ม.)` : ""
        }`
      : "ไม่มีพิกัด GPS";

  // From the bottom edge up: who, where, when, then the logos.
  const lines: [string, number, number][] = [
    [`ถ่ายโดย ${info.takenBy}`, 3.2, 600],
    [place, 3.2, 600],
    [info.takenAt, 4.8, 700],
  ];
  ctx.textAlign = "left";
  let y = h - pad;
  for (const [text, size, weight] of lines) {
    const line = size * 1.5 * u;
    ctx.font = font(size * u, weight);
    print(fit(ctx, text, room), left, y - line / 2, size * u);
    y -= line;
  }

  const gap = 2 * u;
  const ratios = logos.reduce((n, i) => n + i.naturalWidth / i.naturalHeight, 0);
  const lh = Math.min(6.5 * u, (room - gap * (logos.length - 1)) / ratios);
  let x = left;
  ctx.shadowColor = "rgba(11, 18, 32, 0.9)";
  ctx.shadowBlur = 0.8 * u;
  for (const img of logos) {
    const lw = (img.naturalWidth / img.naturalHeight) * lh;
    ctx.drawImage(img, x, y - u - lh, lw, lh);
    x += lw + gap;
  }
  ctx.shadowColor = "transparent";
  ctx.shadowBlur = 0;
}

export async function toJpeg(canvas: HTMLCanvasElement): Promise<Blob> {
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, "image/jpeg", QUALITY)
  );
  if (!blob) throw new Error("บันทึกรูปไม่สำเร็จ");
  return blob;
}
