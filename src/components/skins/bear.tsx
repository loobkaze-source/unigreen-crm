import Image from "next/image";
import { Mali } from "next/font/google";
import "./bear.css";

// Page titles and the plate only; not preloaded, as in nimo.tsx.
const display = Mali({
  subsets: ["thai", "latin"],
  weight: "700",
  display: "swap",
  preload: false,
  variable: "--bear-display",
});

/** Puts --bear-display on the shell, for bear.css. */
export const bearFontVar = display.variable;

/** Takes the workspace plate's place in the sidebar. */
export function BearPlate({ name, orgName }: { name: string; orgName: string }) {
  return (
    <div className="bear-plate flex items-center gap-2.5 px-3 py-2">
      <Image src="/skins/bear/bear.webp" alt="" width={64} height={64} unoptimized className="h-16 w-16 shrink-0" />
      <div className="min-w-0 flex-1">
        <div className={`${display.className} text-base leading-snug`}>Berry Bear</div>
        <div className="truncate text-sm font-semibold leading-snug">{name}</div>
        <div className="truncate text-xs leading-normal opacity-80">{orgName}</div>
      </div>
    </div>
  );
}
