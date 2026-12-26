import { Mali } from "next/font/google";
import "./nimo.css";

// Page titles and the plate only. Not preloaded: the file is fetched when
// something is drawn in it, which is only ever under this skin.
const display = Mali({
  subsets: ["thai", "latin"],
  weight: "700",
  display: "swap",
  preload: false,
  variable: "--nimo-display",
});

/** Puts --nimo-display on the shell, for nimo.css. */
export const nimoFontVar = display.variable;

const LINE = "#4a2a1c";

/** Nimo's face: a green bear hood, a piping-nozzle cap with a star, dizzy eyes. */
export function NimoFace({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 96 112" className={className} aria-hidden>
      <g stroke={LINE} strokeWidth="3" strokeLinejoin="round" strokeLinecap="round">
        {/* Ears and hood */}
        <circle cx="16" cy="54" r="12" fill="#cfe8a4" />
        <circle cx="80" cy="54" r="12" fill="#cfe8a4" />
        <path d="M48 36c26 0 40 16 40 38 0 23-16 35-40 35S8 97 8 74c0-22 14-38 40-38Z" fill="#cfe8a4" />
        {/* Cap: nozzle, ridged collar, star */}
        <path d="M30 34c2-9 9-8 11-19q7-4 14 0c2 11 9 10 11 19Z" fill="#f29bb5" />
        <rect x="24" y="30" width="48" height="14" rx="5" fill="#ee86a6" />
        <path d="M48 2l3.4 6.6 7.4 1.1-5.4 5.2 1.3 7.3L48 18.8l-6.7 3.4 1.3-7.3-5.4-5.2 7.4-1.1Z" fill="#f9e27a" strokeWidth="2.5" />
      </g>
      <path d="M33 33v8M40.5 33v8M48 33v8M55.5 33v8M63 33v8" stroke="#c9587d" strokeWidth="2" strokeLinecap="round" />
      {/* Face */}
      <ellipse cx="48" cy="77" rx="32" ry="26" fill="#f7b48a" />
      <circle cx="24" cy="87" r="7" fill="#ee7d5f" opacity="0.7" />
      <circle cx="72" cy="87" r="7" fill="#ee7d5f" opacity="0.7" />
      {[34, 62].map((x) => (
        <g key={x} transform={`translate(${x} 75)`}>
          <circle r="9" fill="#fbe66b" />
          <path d="M0 0c1.5-2 4 0 3 2.500S-2.5 5-4 2-3-5 .5-5.5 7-2.5 6.5 1.5" fill="none" stroke={LINE} strokeWidth="1.9" strokeLinecap="round" />
        </g>
      ))}
      <path d="M28 61l7-3M68 61l-7-3M41 92q1.8-3 3.5 0t3.5 0 3.5 0 3.5 0" fill="none" stroke={LINE} strokeWidth="2.2" strokeLinecap="round" />
    </svg>
  );
}

/** Takes the workspace plate's place in the sidebar. */
export function NimoPlate({ name, orgName }: { name: string; orgName: string }) {
  return (
    <div className="nimo-plate flex items-center gap-2.5 px-3 py-2.5">
      <NimoFace className="h-16 w-14 shrink-0" />
      <div className="min-w-0 flex-1">
        <div className={`${display.className} text-base leading-snug`}>Taste Explorer</div>
        <div className="truncate text-sm font-semibold leading-snug">{name}</div>
        <div className="truncate text-xs leading-normal opacity-80">{orgName}</div>
      </div>
    </div>
  );
}
