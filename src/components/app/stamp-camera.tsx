"use client";

import { useEffect, useRef, useState } from "react";
import { Download, Loader2, MapPin, MapPinOff, X } from "lucide-react";
import { encodeCells, measureCells, pictureSize, sha256Hex } from "@/lib/photo-seal";
import { drawStamp, loadStampLogos, toJpeg } from "@/lib/photo-stamp";
import { cn } from "@/lib/utils";
import { issuePhotoStamp, sealPhotoStamp } from "@/app/(app)/my-jobs/camera/actions";

type Fix = { lat: number; lng: number; accuracyM: number; at: number };
/** The last stamped photo. Until it is saved it exists nowhere but here. */
type Shot = { file: File; url: string; saved: boolean };

/** A position older than this may be from before the technician arrived. */
const FIX_MAX_AGE = 60_000;
/** How long the shutter waits for a position before going without. */
const FIX_WAIT = 8_000;

const ROUND =
  "flex items-center justify-center rounded-full text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70 disabled:opacity-40";

function cameraError(e: unknown) {
  const name = e instanceof DOMException ? e.name : "";
  if (name === "NotAllowedError")
    return "ยังไม่ได้อนุญาตให้ใช้กล้อง เปิดสิทธิ์กล้องให้แอปนี้ในการตั้งค่าของมือถือ แล้วลองใหม่";
  if (name === "NotFoundError") return "ไม่พบกล้องในเครื่องนี้";
  if (name === "NotReadableError") return "แอปอื่นกำลังใช้กล้องอยู่ ปิดแอปนั้นแล้วลองใหม่";
  return "เปิดกล้องไม่ได้ ลองใหม่อีกครั้ง";
}

/**
 * An iPhone puts a downloaded file in the Files app, and only its share sheet
 * can put a picture in the photo library. An iPad calls itself a Mac.
 */
const savesByShare = (file: File) =>
  (/iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (/Mac/.test(navigator.userAgent) && navigator.maxTouchPoints > 1)) &&
  !!navigator.canShare?.({ files: [file] });

const message = (e: unknown) => (e instanceof Error ? e.message : "ลองใหม่อีกครั้ง");

/**
 * The app's own camera, for photos that have to stand up later.
 *
 * There is no way to pick a file here, on purpose: what is stamped is what the
 * lens saw when the button was pressed. The time, the code and the name come
 * back from the server (issuePhotoStamp), so it needs a signal to shoot — a
 * shot the server never heard about is dropped, not stamped later with a time
 * it wasn't taken at.
 *
 * The photo is saved on this phone and nowhere else. The server keeps only
 * the record its QR points to, with a fingerprint of the picture to tell an
 * edited copy by (photo-seal.ts).
 */
export function StampCamera({
  onClose,
}: {
  /** Told how many photos were saved on the phone. */
  onClose: (saved: number) => void;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const [live, setLive] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [fix, setFix] = useState<Fix | null>(null);
  const [noFix, setNoFix] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [last, setLast] = useState<Shot | null>(null);
  const [saved, setSaved] = useState(0);
  /** Taken but not saved yet: the next thing to press is save, not shoot. */
  const waiting = last !== null && !last.saved;

  useEffect(() => {
    let stream: MediaStream | null = null;
    let gone = false;
    (async () => {
      try {
        const s = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: {
            facingMode: { ideal: "environment" },
            width: { ideal: 1920 },
            height: { ideal: 1440 },
          },
        });
        // Closed while the permission question was still up.
        if (gone) return s.getTracks().forEach((t) => t.stop());
        stream = s;
        // A call or another app can take the camera away mid-visit.
        s.getVideoTracks()[0]?.addEventListener("ended", () => {
          setLive(false);
          setProblem("กล้องหยุดทำงาน กดลองใหม่เพื่อเปิดอีกครั้ง");
        });
        if (video.current) {
          video.current.srcObject = s;
          await video.current.play();
        }
      } catch (e) {
        if (!gone) setProblem(cameraError(e));
      }
    })();
    return () => {
      gone = true;
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [attempt]);

  useEffect(() => {
    loadStampLogos().catch(() => {}); // tried again, and reported, at the shot
    const id = navigator.geolocation?.watchPosition(
      (p) => {
        setNoFix(null);
        setFix({
          lat: p.coords.latitude,
          lng: p.coords.longitude,
          accuracyM: p.coords.accuracy,
          at: Date.now(),
        });
      },
      (e) => {
        setFix(null);
        setNoFix(
          e.code === e.PERMISSION_DENIED
            ? "ยังไม่ได้อนุญาตตำแหน่ง รูปจะขึ้นว่าไม่มีพิกัด"
            : "หาตำแหน่งไม่ได้ รูปจะขึ้นว่าไม่มีพิกัด"
        );
      },
      { enableHighAccuracy: true, maximumAge: 10_000, timeout: 20_000 }
    );
    return () => {
      if (id !== undefined) navigator.geolocation.clearWatch(id);
    };
  }, []);

  // The page behind must not scroll under the thumb.
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeButton.current?.focus({ preventScroll: true });
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  const lastUrl = last?.url;
  useEffect(() => {
    if (lastUrl) return () => URL.revokeObjectURL(lastUrl);
  }, [lastUrl]);

  /**
   * Where the phone is now. A phone standing still may report its place once
   * and then say nothing, so an old fix is asked for again before it is used;
   * and one that has not answered yet, right after opening, is given a moment.
   */
  async function position(): Promise<Fix | null> {
    if (fix && Date.now() - fix.at < FIX_MAX_AGE) return fix;
    if (noFix || !navigator.geolocation) return null;
    return new Promise((resolve) => {
      // Its own timeout doesn't run while the permission question is up.
      setTimeout(() => resolve(null), FIX_WAIT);
      navigator.geolocation.getCurrentPosition(
        (p) => {
          const now = {
            lat: p.coords.latitude,
            lng: p.coords.longitude,
            accuracyM: p.coords.accuracy,
            at: Date.now(),
          };
          setFix(now);
          resolve(now);
        },
        () => resolve(null),
        { enableHighAccuracy: true, maximumAge: 10_000, timeout: FIX_WAIT }
      );
    });
  }

  async function save(shot: Shot) {
    setError(null);
    if (savesByShare(shot.file)) {
      try {
        await navigator.share({ files: [shot.file] });
      } catch (e) {
        // Closing the sheet is not a failure; the photo goes on waiting.
        if (!(e instanceof DOMException && e.name === "AbortError"))
          setError(`บันทึกรูปไม่สำเร็จ: ${message(e)}`);
        return;
      }
    } else {
      const a = document.createElement("a");
      a.href = shot.url;
      a.download = shot.file.name;
      document.body.append(a);
      a.click();
      a.remove();
    }
    if (shot.saved) return; // saved again from the thumbnail
    setLast({ ...shot, saved: true });
    setSaved((n) => n + 1);
  }

  async function shoot() {
    const v = video.current;
    if (!v?.videoWidth || busy || waiting) return;
    setBusy("กำลังบันทึก…");
    setError(null);
    let shot: Shot;
    try {
      const frame = document.createElement("canvas");
      const { w, h } = pictureSize(v.videoWidth, v.videoHeight);
      frame.width = w;
      frame.height = h;
      const ctx = frame.getContext("2d", { willReadFrequently: true });
      if (!ctx) throw new Error("เครื่องนี้บันทึกรูปไม่ได้");
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(v, 0, 0, w, h);
      const shotAt = new Date().toISOString();
      const measure = () => ({
        w,
        h,
        cells: encodeCells(measureCells(ctx.getImageData(0, 0, w, h).data, w, h)),
      });
      const bare = measure();

      const at = await position();
      const res = await issuePhotoStamp(
        at && { lat: at.lat, lng: at.lng, accuracyM: at.accuracyM },
        shotAt,
        bare
      );
      if (!res.ok) throw new Error(res.error);
      const { takenAt, code } = res.stamp;
      const name = `${takenAt} ${code}`.replace(/[^\p{L}\p{M}\p{N}-]+/gu, "_");
      await drawStamp(frame, res.stamp);
      const file = new File([await toJpeg(frame)], `${name}.jpg`, { type: "image/jpeg" });
      // Measured again with the stamp on, so a changed time or place shows as
      // an edit too. Without this the photo would fail its own check, so it is
      // tried twice and then the shot is dropped.
      const sha256 = await sha256Hex(file);
      const stamped = measure();
      const seal = () => sealPhotoStamp(code, sha256, stamped);
      const sealed = await seal().catch(seal);
      if (!sealed.ok) throw new Error(sealed.error);
      shot = { file, url: URL.createObjectURL(file), saved: false };
    } catch (e) {
      setError(`ถ่ายไม่สำเร็จ กรุณาถ่ายใหม่: ${message(e)}`);
      return;
    } finally {
      setBusy(null);
    }
    setLast(shot);
    // The share sheet only opens on a tap of its own, so there it waits for one.
    if (!savesByShare(shot.file)) await save(shot);
  }

  function close() {
    if (busy) return;
    if (waiting && !confirm("รูปล่าสุดยังไม่ได้บันทึกลงเครื่อง ปิดกล้องแล้วรูปนี้จะหายไป ปิดเลยไหม?"))
      return;
    onClose(saved);
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="กล้องถ่ายรูป"
      onKeyDown={(e) => {
        if (e.key === "Escape") close();
      }}
      className="fixed inset-0 z-50 flex flex-col bg-black text-white"
    >
      <div className="flex items-center gap-2 pb-2 pl-[max(1rem,env(safe-area-inset-left))] pr-[max(0.5rem,env(safe-area-inset-right))] pt-[max(0.5rem,env(safe-area-inset-top))]">
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-semibold">กล้องถ่ายรูป</div>
          <div
            className={cn(
              "flex items-center gap-1 text-xs",
              fix ? "text-emerald-300" : "text-amber-300"
            )}
          >
            {noFix ? (
              <MapPinOff className="h-3.5 w-3.5 shrink-0" />
            ) : (
              <MapPin className="h-3.5 w-3.5 shrink-0" />
            )}
            <span>
              {noFix ?? (fix ? `ได้พิกัดแล้ว ±${Math.round(fix.accuracyM)} ม.` : "กำลังหาตำแหน่ง…")}
            </span>
          </div>
        </div>
        <button
          ref={closeButton}
          type="button"
          onClick={close}
          disabled={!!busy}
          aria-label="ปิดกล้อง"
          className={cn(ROUND, "h-11 w-11 shrink-0 hover:bg-white/10")}
        >
          <X className="h-6 w-6" />
        </button>
      </div>

      <div className="relative min-h-0 flex-1">
        {/* object-contain: what is on screen is exactly what is kept. */}
        <video
          ref={video}
          playsInline
          muted
          autoPlay
          onPlaying={() => setLive(true)}
          className="h-full w-full object-contain"
        />
        {problem ? (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 bg-black px-8 text-center">
            <p className="max-w-sm text-sm">{problem}</p>
            <button
              type="button"
              onClick={() => {
                setProblem(null);
                setAttempt((n) => n + 1);
              }}
              className="h-11 rounded-full bg-white/15 px-6 text-sm font-medium hover:bg-white/25"
            >
              ลองใหม่
            </button>
          </div>
        ) : !live ? (
          <div className="absolute inset-0 flex items-center justify-center">
            <Loader2 className="h-8 w-8 animate-spin" aria-label="กำลังเปิดกล้อง" />
          </div>
        ) : null}
        {error ? (
          <p
            role="alert"
            className="absolute inset-x-3 bottom-3 rounded-md bg-red-700 px-3 py-2 text-sm"
          >
            {error}
          </p>
        ) : null}
      </div>

      <div className="flex flex-col gap-3 pb-[max(1rem,env(safe-area-inset-bottom))] pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] pt-3">
        {waiting ? (
          <p className="text-center text-xs">กดบันทึก แล้วเลือก “บันทึกรูปภาพ” รูปเก็บอยู่ในเครื่องนี้เท่านั้น</p>
        ) : null}
        <div className="grid grid-cols-[1fr_auto_1fr] items-center">
          <div className="flex items-center gap-2 text-xs" aria-live="polite">
            {last ? (
              <button
                type="button"
                onClick={() => save(last)}
                aria-label="บันทึกรูปล่าสุดลงเครื่องอีกครั้ง"
                className="shrink-0 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
              >
                {/* eslint-disable-next-line @next/next/no-img-element -- a blob: URL */}
                <img src={last.url} alt="" className="h-14 w-14 rounded-md object-cover" />
              </button>
            ) : null}
            {busy ?? (saved ? `ลงเครื่องแล้ว ${saved} รูป` : null)}
          </div>
          {waiting ? (
            <button
              type="button"
              onClick={() => save(last)}
              className={cn(ROUND, "h-18 gap-2 bg-primary px-5 text-sm font-semibold")}
            >
              <Download className="h-5 w-5" /> บันทึก
            </button>
          ) : (
            <button
              type="button"
              onClick={shoot}
              disabled={!live || !!problem || !!busy}
              aria-label="ถ่ายรูป"
              className={cn(ROUND, "h-18 w-18 border-4 border-white bg-white/20 active:bg-white/60")}
            >
              {busy ? <Loader2 className="h-7 w-7 animate-spin" /> : null}
            </button>
          )}
          <div className="flex justify-end">
            {waiting ? (
              <button
                type="button"
                onClick={() => {
                  if (confirm("ทิ้งรูปที่ยังไม่ได้บันทึกแล้วถ่ายใหม่?")) setLast(null);
                }}
                className="h-11 rounded-full px-3 text-sm hover:bg-white/10"
              >
                ทิ้งรูปนี้
              </button>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}
