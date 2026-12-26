import Image from "next/image";
import { Chakra_Petch } from "next/font/google";
import "./mecha.css";

// Page titles and the plate only; not preloaded, as in nimo.tsx.
const display = Chakra_Petch({
  subsets: ["thai", "latin"],
  weight: "700",
  display: "swap",
  preload: false,
  variable: "--mecha-display",
});

/** Puts --mecha-display on the shell, for mecha.css. */
export const mechaFontVar = display.variable;

/** Takes the workspace plate's place in the sidebar: the pilot's unit card. */
export function MechaPlate({ name, orgName }: { name: string; orgName: string }) {
  return (
    <div className="mecha-plate flex items-center gap-2.5 px-2.5 py-2">
      <Image src="/skins/mecha/head.webp" alt="" width={64} height={64} unoptimized className="h-16 w-16 shrink-0" />
      <div className="min-w-0 flex-1">
        <div className={`${display.className} text-base leading-snug tracking-[0.08em]`}>EL-01 PILOT</div>
        <div className="truncate text-sm font-semibold leading-snug">{name}</div>
        <div className="truncate text-xs leading-normal opacity-80">{orgName}</div>
      </div>
    </div>
  );
}
