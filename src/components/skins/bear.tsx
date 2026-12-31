import Image from "next/image";
import { maliClass, maliVars } from "@/fonts/mali";
import "./bear.css";

/** Puts the display font's variables on the shell, for bear.css: page titles
 *  and the plate only. */
export const bearFontVar = maliVars;

/** Takes the workspace plate's place in the sidebar. */
export function BearPlate({ name, orgName }: { name: string; orgName: string }) {
  return (
    <div className="bear-plate flex items-center gap-2.5 px-3 py-2">
      <Image src="/skins/bear/bear.webp" alt="" width={64} height={64} unoptimized className="h-16 w-16 shrink-0" />
      <div className="min-w-0 flex-1">
        <div className={`${maliClass} text-base leading-snug`}>Berry Bear</div>
        <div className="truncate text-sm font-semibold leading-snug">{name}</div>
        <div className="truncate text-xs leading-normal opacity-80">{orgName}</div>
      </div>
    </div>
  );
}
