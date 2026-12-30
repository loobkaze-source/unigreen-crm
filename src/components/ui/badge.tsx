import * as React from "react";
import { cn } from "@/lib/utils";

type Tone =
  | "default"
  | "primary"
  | "success"
  | "warning"
  | "danger"
  | "info"
  | "violet"
  | "teal"
  | "muted";

const tones: Record<Tone, string> = {
  default: "bg-muted text-muted-foreground",
  primary: "bg-accent text-accent-foreground",
  success: "bg-green-100 text-green-700 dark:bg-green-950/60 dark:text-green-400",
  warning: "bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-400",
  danger: "bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-400",
  info: "bg-sky-100 text-sky-700 dark:bg-sky-950/60 dark:text-sky-400",
  violet: "bg-violet-100 text-violet-700 dark:bg-violet-950/60 dark:text-violet-400",
  teal: "bg-teal-100 text-teal-700 dark:bg-teal-950/60 dark:text-teal-400",
  muted: "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400",
};

export function Badge({
  tone = "default",
  className,
  ...props
}: React.HTMLAttributes<HTMLSpanElement> & { tone?: Tone }) {
  return (
    <span
      className={cn(
        // One line, always: a label that breaks inside a fully rounded pill
        // turns into a blob. A badge holding free text that may run long
        // opts back out with className="whitespace-normal". Print keeps the
        // wrapping the report sheets were laid out with.
        "inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium print:whitespace-normal",
        tones[tone],
        className
      )}
      {...props}
    />
  );
}
