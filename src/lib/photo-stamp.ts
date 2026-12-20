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
  jobCode: string;
  siteName: string | null;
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
 * The photo with its stamp, as one JPEG.
 *
 * The stamp is a band added below the picture rather than laid over it, so it
 * hides nothing of what was photographed. Throws rather than return a photo
 * without it: an unstamped file taken for a stamped one would be worse than
 * none. `frame` is already at its final size (pictureSize), because the
 * fingerprint was measured on exactly these pixels.
 */
export async function stampPhoto(frame: HTMLCanvasElement, info: StampInfo): Promise<Blob> {
  const logos = await loadStampLogos();

  const { width: w, height: h } = frame;
  // Everything is sized off the short edge, so upright and sideways shots
  // carry a stamp of the same size.
  const u = Math.min(w, h) / 100;

  const pad = 3 * u;
  const qr = QRCode.create(info.url, { errorCorrectionLevel: "M" });
  const modules = qr.modules.size;
  // Whole pixels per module, or the edges blur and a phone can't read it.
  const px = Math.max(3, Math.round((24 * u) / (modules + 8)));
  const qrSize = px * (modules + 8);
  const codeH = 4 * u;
  const band = Math.round(qrSize + codeH + pad * 1.5);

  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h + band;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("เครื่องนี้ประทับข้อมูลลงรูปไม่ได้");
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(frame, 0, 0);
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, h, w, band);

  // The QR on the right, with the quiet zone it needs, and its code in words.
  const qx = Math.round(w - pad / 2 - qrSize);
  const qy = Math.round(h + pad / 2);
  ctx.fillStyle = "#000000";
  for (let r = 0; r < modules; r++)
    for (let c = 0; c < modules; c++)
      if (qr.modules.get(r, c)) ctx.fillRect(qx + (c + 4) * px, qy + (r + 4) * px, px, px);

  const family = getComputedStyle(document.body).fontFamily;
  const font = (size: number, weight: number) => `${weight} ${Math.round(size)}px ${family}`;
  await Promise.all([400, 700].map((n) => document.fonts.load(font(20, n), "กA0")));
  ctx.textBaseline = "middle";
  ctx.textAlign = "center";
  ctx.font = font(2.7 * u, 700);
  ctx.fillText(showCode(info.code), qx + qrSize / 2, qy + qrSize + codeH / 4);

  const left = pad;
  const room = qx - pad - left;

  // The logos in one row, as tall as the room allows.
  const gap = 2 * u;
  const ratios = logos.reduce((n, i) => n + i.naturalWidth / i.naturalHeight, 0);
  const lh = Math.min(7.5 * u, (room - gap * (logos.length - 1)) / ratios);
  let x = left;
  for (const img of logos) {
    const lw = (img.naturalWidth / img.naturalHeight) * lh;
    ctx.drawImage(img, x, h + pad, lw, lh);
    x += lw + gap;
  }

  const place =
    info.lat !== null && info.lng !== null
      ? `${info.lat.toFixed(6)}, ${info.lng.toFixed(6)}${
          info.accuracyM !== null ? ` (±${Math.round(info.accuracyM)} ม.)` : ""
        }`
      : "ไม่มีพิกัด GPS";
  const lines: [string, number, number][] = [
    [info.takenAt, 4.4, 700],
    [place, 3.1, 400],
    [[info.jobCode, info.siteName].filter(Boolean).join(" · "), 3.1, 400],
    [`ถ่ายโดย ${info.takenBy}`, 3.1, 400],
  ];
  ctx.textAlign = "left";
  const top = h + pad + lh + u;
  const step = (band - pad - lh - u - pad / 2) / lines.length;
  lines.forEach(([text, size, weight], i) => {
    ctx.font = font(size * u, weight);
    ctx.fillStyle = weight === 700 ? "#0f172a" : "#334155";
    ctx.fillText(fit(ctx, text, room), left, top + step * (i + 0.5));
  });

  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, "image/jpeg", QUALITY)
  );
  if (!blob) throw new Error("บันทึกรูปไม่สำเร็จ");
  return blob;
}
