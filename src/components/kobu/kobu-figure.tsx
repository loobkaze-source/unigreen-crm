"use client";

import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { KobuEngine, type KobuData } from "./kobu-engine";
import { KobuLife, type KobuMood } from "./kobu-life";

/** Fetched once per page load, and kept while KOBU is put away and brought back. */
let model: Promise<KobuData> | null = null;
function loadModel() {
  model ??= fetch("/kobu/kobu.json")
    .then((r) => {
      if (!r.ok) throw new Error(`kobu.json: ${r.status}`);
      return r.json() as Promise<KobuData>;
    })
    .catch((e) => {
      model = null;
      throw e;
    });
  return model;
}

const FRAME = 1000 / 30;
const FRAME_ASLEEP = 1000 / 10;

/** KOBU himself, moving. A still picture stands in where 3D is not available. */
export function KobuFigure({ mood, greet, className }: { mood: KobuMood; greet: boolean; className?: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const lifeRef = useRef<KobuLife | null>(null);
  const redrawRef = useRef<() => void>(() => {});
  const greetRef = useRef(greet);
  const moodRef = useRef(mood);
  const [state, setState] = useState<"loading" | "live" | "still">("loading");

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let engine: KobuEngine | null = null;
    let frame = 0;
    let gone = false;
    const life = new KobuLife();
    life.mood = moodRef.current;
    lifeRef.current = life;
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)");

    let last = 0;
    const loop = (now: number) => {
      frame = requestAnimationFrame(loop);
      const since = now - last;
      if (since < (life.asleep ? FRAME_ASLEEP : FRAME) - 4) return;
      last = now;
      const dt = Math.min(0.1, since / 1000);
      engine?.draw(life.step(dt), dt);
    };
    const start = () => {
      cancelAnimationFrame(frame);
      if (!engine) return;
      if (calm.matches) engine.draw(life.still(), 0);
      else frame = requestAnimationFrame(loop);
    };
    redrawRef.current = () => {
      if (calm.matches) engine?.draw(life.still(), 0);
    };

    const onMove = (e: PointerEvent) => {
      const box = canvas.getBoundingClientRect();
      const clamp = (v: number) => Math.max(-1, Math.min(1, v));
      life.stir();
      life.gaze = {
        x: clamp((e.clientX - (box.left + box.width / 2)) / 500),
        y: clamp((e.clientY - (box.top + box.height * 0.45)) / 400),
      };
    };
    const onKey = () => life.stir();
    const onLost = (e: Event) => {
      e.preventDefault();
      cancelAnimationFrame(frame);
      if (!gone) setState("still");
    };

    loadModel()
      .then((data) => {
        if (gone) return;
        engine = new KobuEngine(canvas, data);
        if (greetRef.current) life.play("wave");
        setState("live");
        start();
      })
      .catch((e) => {
        console.warn("KOBU stays a picture:", e);
        if (!gone) setState("still");
      });
    window.addEventListener("pointermove", onMove, { passive: true });
    window.addEventListener("keydown", onKey);
    calm.addEventListener("change", start);
    canvas.addEventListener("webglcontextlost", onLost);
    return () => {
      gone = true;
      cancelAnimationFrame(frame);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("keydown", onKey);
      calm.removeEventListener("change", start);
      canvas.removeEventListener("webglcontextlost", onLost);
      lifeRef.current = null;
    };
  }, []);

  useEffect(() => {
    const was = moodRef.current;
    moodRef.current = mood;
    const life = lifeRef.current;
    if (!life || was === mood) return;
    life.stir();
    life.mood = mood;
    // Pleased to be asked, and pleased to have answered.
    if ((was === "idle" && mood === "listen") || (was === "talk" && mood === "listen")) life.play("hop");
    redrawRef.current();
  }, [mood]);

  return (
    <span className={cn("relative block", className)}>
      <span aria-hidden className="absolute bottom-[3%] left-1/2 h-[7%] w-[56%] -translate-x-1/2 rounded-[50%] bg-slate-900/25 blur-[3px]" />
      {state === "still" ? (
        // eslint-disable-next-line @next/next/no-img-element -- a small fixed picture; nothing to optimise
        <img src="/kobu/kobu.png" alt="" className="relative h-full w-full object-contain" />
      ) : (
        <canvas
          ref={canvasRef}
          aria-hidden
          className={cn("relative block h-full w-full transition-opacity duration-500", state === "loading" && "opacity-0")}
        />
      )}
    </span>
  );
}
