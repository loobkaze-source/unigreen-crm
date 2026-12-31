"use client";

import { useEffect, useRef, useState } from "react";
import { SendHorizontal, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";

const LIMIT_SECONDS = 5 * 60;

/** MP4 first: an older iPhone cannot play WebM. */
const TYPES = ["audio/mp4;codecs=mp4a.40.2", "audio/mp4", "audio/webm;codecs=opus", "audio/webm"];

export const canRecord = () =>
  typeof window !== "undefined" && "MediaRecorder" in window && !!navigator.mediaDevices?.getUserMedia;

/** Records from the moment it appears. Hands back the recording, or null if thrown away. */
export function VoiceRecorder({ onDone }: { onDone: (voice: File | null) => void }) {
  const [seconds, setSeconds] = useState(0);
  const [on, setOn] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const keep = useRef(false);
  const done = useRef(onDone);
  useEffect(() => {
    done.current = onDone;
  });

  useEffect(() => {
    let gone = false;
    let stream: MediaStream | null = null;
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        if (gone) return stream.getTracks().forEach((t) => t.stop());
        const type = TYPES.find((t) => MediaRecorder.isTypeSupported(t));
        const rec = new MediaRecorder(stream, { mimeType: type, audioBitsPerSecond: 48000 });
        const parts: Blob[] = [];
        rec.ondataavailable = (e) => e.data.size && parts.push(e.data);
        rec.onstop = () => {
          stream?.getTracks().forEach((t) => t.stop());
          if (gone) return;
          const kind = (rec.mimeType || type || "audio/webm").split(";")[0];
          const voice = new File(parts, `ข้อความเสียง.${kind === "audio/mp4" ? "m4a" : "webm"}`, { type: kind });
          done.current(keep.current && voice.size ? voice : null);
        };
        rec.start();
        recorder.current = rec;
        setOn(true);
      } catch (e) {
        stream?.getTracks().forEach((t) => t.stop());
        if (gone) return;
        const name = (e as DOMException).name;
        setError(
          name === "NotAllowedError"
            ? "ยังไม่ได้อนุญาตให้ใช้ไมโครโฟน เปิดได้ในตั้งค่าของเบราว์เซอร์หรือแอป"
            : name === "NotFoundError"
              ? "ไม่พบไมโครโฟนในเครื่องนี้"
              : "อัดเสียงไม่ได้"
        );
      }
    })();
    return () => {
      gone = true;
      if (recorder.current && recorder.current.state !== "inactive") recorder.current.stop();
      else stream?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  function finish(send: boolean) {
    keep.current = send;
    if (recorder.current && recorder.current.state !== "inactive") recorder.current.stop();
    else onDone(null);
  }

  useEffect(() => {
    if (!on) return;
    const from = Date.now();
    const timer = setInterval(() => {
      const s = Math.floor((Date.now() - from) / 1000);
      setSeconds(s);
      // Long enough: it waits here, still to be sent or thrown away.
      if (s >= LIMIT_SECONDS && recorder.current?.state === "recording") recorder.current.pause();
    }, 250);
    return () => clearInterval(timer);
  }, [on]);

  const full = seconds >= LIMIT_SECONDS;
  const shown = Math.min(seconds, LIMIT_SECONDS);
  return (
    <div className="flex items-center gap-2" role="group" aria-label="กำลังอัดเสียง">
      <Button type="button" variant="ghost" size="icon" onClick={() => finish(false)} aria-label="ทิ้งเสียงที่อัด" title="ทิ้ง">
        <Trash2 className="h-5 w-5" />
      </Button>
      <div className="flex min-h-(--control-h) min-w-0 flex-1 items-center gap-2 rounded-3xl bg-muted px-4 dark:bg-[#2c2c2e] text-sm">
        {error ? (
          <span role="alert" className="text-destructive">
            {error}
          </span>
        ) : (
          <>
            <span aria-hidden className={full || !on ? "h-2.5 w-2.5 rounded-full bg-muted-foreground" : "h-2.5 w-2.5 animate-pulse rounded-full bg-destructive"} />
            <span className="tabular-nums">
              {Math.floor(shown / 60)}:{String(shown % 60).padStart(2, "0")}
            </span>
            <span className="truncate text-muted-foreground">
              {full ? "ครบ 5 นาทีแล้ว กดส่งหรือทิ้ง" : on ? "กำลังอัดเสียง" : "กำลังเปิดไมโครโฟน"}
            </span>
          </>
        )}
      </div>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        disabled={!on || seconds < 1}
        onClick={() => finish(true)}
        aria-label="ส่งข้อความเสียง"
        title="ส่งข้อความเสียง"
        className="text-primary hover:text-primary"
      >
        <SendHorizontal className="h-5 w-5 fill-current" />
      </Button>
    </div>
  );
}
