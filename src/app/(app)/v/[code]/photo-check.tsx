"use client";

import { useRef, useState } from "react";
import { CircleAlert, CircleCheck, FileSearch } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  changedCells,
  decodeCells,
  gridSize,
  measureCells,
  sha256Hex,
  type PictureCells,
} from "@/lib/photo-seal";
import { cn } from "@/lib/utils";

type Result = { good: boolean; text: string };

/** Past this share of changed squares it is not a touched-up spot any more. */
const MOSTLY = 0.3;

/**
 * Checks a copy of the photo against the fingerprint taken at the shutter.
 * The file is read in this browser and goes nowhere.
 */
export function PhotoCheck({
  picture,
  sha256,
}: {
  picture: PictureCells;
  /** Null when the shot was dropped before it was finished. */
  sha256: string | null;
}) {
  const input = useRef<HTMLInputElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [shown, setShown] = useState(false);
  const [busy, setBusy] = useState(false);

  /** Draws the photo, marks what changed, and says what it found. */
  async function check(file: File): Promise<Result> {
    const image = await createImageBitmap(file, { imageOrientation: "from-image" });
    const { w, h } = picture;
    const ctx = canvas.current?.getContext("2d", { willReadFrequently: true });
    if (!canvas.current || !ctx) throw new Error("no canvas");
    // A copy shrunk on the way has the same shape, give or take a rounded pixel.
    const height = Math.round((image.height * w) / image.width);
    const sameShape = Math.abs(height - h) <= h * 0.005;
    canvas.current.width = w;
    canvas.current.height = sameShape ? h : height;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(image, 0, 0, w, canvas.current.height);
    image.close();
    setShown(true);

    if ((await sha256Hex(file)) === sha256)
      return { good: true, text: "ไฟล์ต้นฉบับ ตรงกับตอนถ่ายทุกไบต์ ไม่ถูกแก้ไข" };
    if (!sha256)
      return { good: false, text: "การถ่ายครั้งนี้ไม่สำเร็จ แอปไม่ได้ออกรูปให้ ไม่ควรมีรูปที่ใช้รหัสนี้" };
    if (!sameShape)
      return { good: false, text: "สัดส่วนไม่ตรงกับตอนถ่าย รูปถูกครอปหรือเป็นคนละรูป" };

    const { cols, rows } = gridSize(w, h);
    const changed = changedCells(
      decodeCells(picture.cells),
      measureCells(ctx.getImageData(0, 0, w, h).data, w, h)
    );
    if (!changed.length)
      return {
        good: true,
        text: "ไม่พบการตัดแต่ง แต่ไม่ใช่ไฟล์ต้นฉบับ อาจถูกบีบอัดตอนส่งต่อ จุดแก้ที่เล็กมากอาจตรวจไม่เจอ ถ้าต้องการผลที่แน่นอนให้ขอไฟล์ต้นฉบับจากมือถือช่าง",
      };
    if (changed.length > cols * rows * MOSTLY)
      return {
        good: false,
        text: "ภาพไม่ตรงกับตอนถ่ายเป็นส่วนใหญ่ เป็นคนละรูป ถูกครอป หรือถูกปรับแสงทั้งภาพ",
      };
    ctx.fillStyle = "rgba(220, 38, 38, 0.45)";
    for (const i of changed)
      ctx.fillRect(
        ((i % cols) * w) / cols,
        (Math.floor(i / cols) * h) / rows,
        w / cols,
        h / rows
      );
    return { good: false, text: "ภาพบางจุดไม่ตรงกับตอนถ่าย ดูบริเวณสีแดง" };
  }

  async function pick(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    setResult(null);
    setShown(false);
    try {
      setResult(await check(file));
    } catch {
      setResult({ good: false, text: "เปิดไฟล์นี้เป็นรูปไม่ได้" });
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  }

  const Icon = result?.good ? CircleCheck : CircleAlert;
  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">
        เลือกไฟล์รูปที่ได้รับ ระบบจะเทียบกับลายนิ้วมือภาพตอนกดถ่าย ไฟล์ถูกตรวจในเครื่องนี้
        ไม่ถูกอัปโหลด
      </p>
      <input
        ref={input}
        type="file"
        accept="image/*"
        hidden
        aria-label="ไฟล์รูปที่จะตรวจ"
        onChange={(e) => pick(e.target.files?.[0])}
      />
      <Button variant="secondary" disabled={busy} onClick={() => input.current?.click()}>
        <FileSearch className="h-4 w-4" /> {busy ? "กำลังตรวจ…" : "เลือกรูปมาตรวจ"}
      </Button>
      <p
        role="status"
        className={cn(
          "flex gap-2 text-sm font-medium",
          result?.good
            ? "text-emerald-700 dark:text-emerald-400"
            : "text-red-700 dark:text-red-400"
        )}
      >
        {result ? (
          <>
            <Icon className="mt-0.5 h-4 w-4 shrink-0" /> {result.text}
          </>
        ) : null}
      </p>
      <canvas
        ref={canvas}
        className={cn("max-h-[70vh] max-w-full rounded-lg border border-border", !shown && "hidden")}
      />
    </div>
  );
}
