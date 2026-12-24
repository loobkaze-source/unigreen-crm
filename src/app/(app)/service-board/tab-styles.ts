import { cn } from "@/lib/utils";

/** The board tabs, drawn the same on the board and on its ภาพรวม page. */
export const TAB_STRIP =
  "mb-4 flex gap-1 overflow-x-auto overflow-y-hidden overscroll-x-contain border-b border-border";

export const tabClass = (active: boolean) =>
  cn(
    // The ring is drawn inside: the strip clips what spills out.
    "relative -mb-px inline-flex shrink-0 items-center whitespace-nowrap rounded-t-md border-b-2 px-4 py-2 text-sm font-medium transition-colors pointer-coarse:min-h-11",
    "active:bg-muted/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
    active
      ? "border-primary text-primary"
      : "border-transparent text-muted-foreground hover:bg-muted/60 hover:text-foreground"
  );
