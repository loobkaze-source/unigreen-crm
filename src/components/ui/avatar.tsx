import Image from "next/image";
import { cn } from "@/lib/utils";
import { initials } from "@/lib/utils";

// Each colour has a night pair: a pastel disc on a dark card is the brightest
// thing on the screen. Written out in full, so Tailwind finds every class.
const palette = [
  "bg-indigo-100 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300",
  "bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300",
  "bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300",
  "bg-sky-100 text-sky-700 dark:bg-sky-950/60 dark:text-sky-300",
  "bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300",
  "bg-violet-100 text-violet-700 dark:bg-violet-950/60 dark:text-violet-300",
];

function colorFor(seed: string) {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  return palette[h % palette.length];
}

export function Avatar({
  name,
  text,
  src,
  className,
}: {
  name: string | null | undefined;
  /** Optional short label to show inside the circle (e.g. a nickname) instead of initials. */
  text?: string | null;
  /** A picked avatar image. Falls back to initials when absent. */
  src?: string | null;
  className?: string;
}) {
  const label = name || "?";
  if (src) {
    return (
      <span
        className={cn(
          "relative inline-flex h-9 w-9 shrink-0 overflow-hidden rounded-full bg-muted",
          className
        )}
        title={label}
      >
        <Image src={src} alt={label} fill sizes="96px" className="object-cover" />
      </span>
    );
  }
  const display = text && text.trim() ? text.trim().slice(0, 4) : initials(label);
  return (
    <span
      className={cn(
        "inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xs font-semibold",
        colorFor(label),
        className
      )}
      title={label}
    >
      {display}
    </span>
  );
}
