import { splitSiteName } from "@/lib/site-name";
import { cn } from "@/lib/utils";

/**
 * A site's name with its GSD ID on a line of its own above it. Spans, so it can
 * sit in a link or a list card; `className` is for the name's line.
 */
export function SiteName({ stored, className }: { stored: string; className?: string }) {
  const { gsdId, name } = splitSiteName(stored);
  return (
    <>
      {gsdId ? (
        <span className="block font-mono text-xs font-normal text-muted-foreground">{gsdId}</span>
      ) : null}
      <span className={cn("block break-words", className)}>{name}</span>
    </>
  );
}
