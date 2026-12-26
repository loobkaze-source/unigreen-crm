"use client";

import { Chonburi } from "next/font/google";
import "./pirate.css";

// Page titles and the poster only. Not preloaded: the file is fetched when
// something is drawn in it, which is only ever under this skin.
const display = Chonburi({
  subsets: ["thai", "latin"],
  weight: "400",
  display: "swap",
  preload: false,
  variable: "--pirate-display",
});

/** Puts --pirate-display on the shell, for pirate.css. */
export const pirateFontVar = display.variable;

/** An original emblem: a skull in a tricorn and eye patch over two cutlasses. */
export function PirateEmblem({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 96 96" className={className} aria-hidden>
      {/* Cutlasses */}
      {[1, -1].map((s) => (
        <g key={s} transform={s < 0 ? "translate(96 0) scale(-1 1)" : undefined}>
          <path d="M9 33C22 58 45 76 72 84l4-6C50 68 31 53 16 30Z" fill="#dfe5e8" stroke="#2a190c" strokeWidth="2.5" strokeLinejoin="round" />
          <path d="M69 74q9 4 6 15" fill="none" stroke="#2a190c" strokeWidth="7" strokeLinecap="round" />
          <path d="M69 74q9 4 6 15" fill="none" stroke="#e2a81f" strokeWidth="3.5" strokeLinecap="round" />
          <path d="M76 82l11 5" stroke="#2a190c" strokeWidth="7" strokeLinecap="round" />
          <path d="M76 82l11 5" stroke="#a3392b" strokeWidth="3.5" strokeLinecap="round" />
        </g>
      ))}
      {/* Skull */}
      <path d="M26 45c0-15 10-22 22-22s22 7 22 22c0 9-3 14-8 17v8c0 4-3 6-7 6H41c-4 0-7-2-7-6v-8c-5-3-8-8-8-17Z" fill="#fffaf0" stroke="#2a190c" strokeWidth="3" strokeLinejoin="round" />
      <path d="M43 68v8M48 68v8M53 68v8" stroke="#2a190c" strokeWidth="2.2" strokeLinecap="round" />
      <path d="M48 55l-3.5 6h7Z" fill="#2a190c" />
      <circle cx="58" cy="50" r="5.5" fill="#2a190c" />
      <path d="M27 40l42 9" stroke="#2a190c" strokeWidth="2.5" />
      <path d="M31 44q8-2 14 3 0 11-7 11-7-1-7-14Z" fill="#2a190c" />
      {/* Tricorn */}
      <path d="M12 35C20 29 27 24 31 13c8-6 26-6 34 0 4 11 11 16 19 22-10 7-23 3-36 3s-26 4-36-3Z" fill="#7d2219" stroke="#2a190c" strokeWidth="3" strokeLinejoin="round" />
      <path d="M17 34c11 3 20 0 31 0s20 3 31 0" fill="none" stroke="#f0bf3c" strokeWidth="3" strokeLinecap="round" />
      <circle cx="48" cy="23" r="4.5" fill="#f0bf3c" stroke="#2a190c" strokeWidth="2" />
    </svg>
  );
}

/** Takes the workspace plate's place in the sidebar: a small WANTED poster. */
export function PiratePoster({ name, orgName }: { name: string; orgName: string }) {
  return (
    <div className="pirate-poster flex items-center gap-3 px-3 py-2.5">
      <PirateEmblem className="h-14 w-14 shrink-0" />
      <div className="min-w-0 flex-1">
        <div className={`${display.className} text-lg leading-snug tracking-[0.14em]`}>WANTED</div>
        <div className="truncate text-sm font-semibold leading-snug">กัปตัน {name}</div>
        <div className="truncate text-xs leading-normal opacity-80">{orgName}</div>
      </div>
    </div>
  );
}
