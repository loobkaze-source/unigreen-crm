import Image from "next/image";
import { chakraPetchClass, chakraPetchVars } from "@/fonts/chakra-petch";
import "./mecha.css";

/** Puts the display font's variables on the shell, for mecha.css: page titles
 *  and the plate only. */
export const mechaFontVar = chakraPetchVars;

/** Takes the workspace plate's place in the sidebar: the pilot's unit card. */
export function MechaPlate({ name, orgName }: { name: string; orgName: string }) {
  return (
    <div className="mecha-plate flex items-center gap-2.5 px-2.5 py-2">
      <Image src="/skins/mecha/head.webp" alt="" width={64} height={64} unoptimized className="h-16 w-16 shrink-0" />
      <div className="min-w-0 flex-1">
        <div className={`${chakraPetchClass} text-base leading-snug tracking-[0.08em]`}>EL-01 PILOT</div>
        <div className="truncate text-sm font-semibold leading-snug">{name}</div>
        <div className="truncate text-xs leading-normal opacity-80">{orgName}</div>
      </div>
    </div>
  );
}
