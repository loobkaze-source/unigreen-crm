import * as React from "react";
import { cn } from "@/lib/utils";

export function Card({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        "rounded-lg border border-border bg-card text-card-foreground shadow-sm",
        className
      )}
      {...props}
    />
  );
}

/*
 * Card padding: 16px on a phone, 20px from `sm` up. Held in a variable so the
 * breakpoint changes one value: a caller's `p-4` then replaces the padding at
 * every width, where a separate `sm:px-5` would have come back over it.
 */
const cardPad = "[--card-pad:1rem] sm:[--card-pad:1.25rem]";

export function CardHeader({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(cardPad, "flex flex-col gap-1 px-(--card-pad) pt-(--card-pad) pb-3", className)}
      {...props}
    />
  );
}

export function CardTitle({
  className,
  ...props
}: React.HTMLAttributes<HTMLHeadingElement>) {
  return (
    // leading-snug, not none: a Thai title that wraps needs the room above
    // and below the line for its vowels and tone marks.
    <h3
      className={cn("min-w-0 text-sm font-semibold leading-snug", className)}
      {...props}
    />
  );
}

export function CardContent({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(cardPad, "px-(--card-pad) pb-(--card-pad)", className)}
      {...props}
    />
  );
}
