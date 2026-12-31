"use client";

import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";
import { useStoredChoice } from "@/lib/use-stored-choice";
import { KobuChat } from "./kobu-chat";
import { KobuFigure } from "./kobu-figure";
import type { KobuMood } from "./kobu-life";

const GREETED = "kobu-greeted";
/** Says hello once per tab's life, not on every load of the page. */
function firstMeeting() {
  try {
    return !sessionStorage.getItem(GREETED);
  } catch {
    return false;
  }
}

/** KOBU in the corner, and the window for asking him things. */
export default function KobuWidget() {
  const [place, setPlace] = useStoredChoice("kobu", ["out", "away"] as const, "out");
  const [open, setOpen] = useState(false);
  const [mood, setMood] = useState<KobuMood>("listen");
  const [hello, setHello] = useState(firstMeeting);
  const button = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!hello) return;
    try {
      sessionStorage.setItem(GREETED, "1");
    } catch {
      // Storage blocked: he will just say hello again.
    }
    const t = setTimeout(() => setHello(false), 9000);
    return () => clearTimeout(t);
  }, [hello]);

  function close() {
    setOpen(false);
    button.current?.focus({ preventScroll: true });
  }

  if (place === "away")
    return (
      <button
        type="button"
        onClick={() => setPlace("out")}
        title="เรียก KOBU"
        aria-label="เรียก KOBU ผู้ช่วยวิธีใช้งาน"
        className="fixed bottom-4 right-4 z-20 h-12 w-12 overflow-hidden rounded-full border border-border bg-card shadow-md hover:shadow-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring print:hidden"
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- a small fixed picture; nothing to optimise */}
        <img src="/kobu/kobu.png" alt="" className="absolute left-1/2 top-0 w-[4.25rem] max-w-none -translate-x-1/2 -translate-y-[0.9rem]" />
      </button>
    );

  return (
    // The box itself lets clicks through: only he and his window take them.
    <div data-kobu="out" className="pointer-events-none fixed bottom-2 right-4 z-20 flex flex-col items-end gap-1 print:hidden">
      <div className="pointer-events-auto">
        <KobuChat open={open} onClose={close} onMood={setMood} />
      </div>
      {hello && !open ? (
        <p className="mr-2 rounded-2xl rounded-br-sm border border-border bg-card px-3.5 py-2 text-sm text-card-foreground shadow-md">
          สวัสดีครับ ถามวิธีใช้งานกับผมได้นะ
        </p>
      ) : null}
      <div className="group pointer-events-auto relative">
        <button
          ref={button}
          type="button"
          onClick={() => (open ? close() : setOpen(true))}
          aria-expanded={open}
          aria-controls="kobu-chat"
          title="ถาม KOBU"
          aria-label="ถาม KOBU ผู้ช่วยวิธีใช้งาน"
          className="block rounded-2xl transition-transform hover:scale-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none"
        >
          <KobuFigure mood={open ? mood : "idle"} greet={hello} className="h-26 w-[5.2rem]" />
        </button>
        <button
          type="button"
          onClick={() => {
            setOpen(false);
            setPlace("away");
          }}
          title="ซ่อน KOBU"
          aria-label="ซ่อน KOBU"
          className={cn(
            "absolute -right-2 top-0 flex h-5 w-5 items-center justify-center rounded-full border border-border bg-card text-muted-foreground opacity-0 shadow-sm transition-opacity",
            "hover:text-foreground focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring group-hover:opacity-100"
          )}
        >
          <X className="h-3 w-3" />
        </button>
      </div>
    </div>
  );
}
