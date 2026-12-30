import { splitSiteName } from "@/lib/site-name";
import { cn } from "@/lib/utils";

/**
 * A site's name with its GSD ID on a line of its own above it. Spans, so it can
 * sit in a link or a list card; `className` is for the name's line. `code` is
 * for a record that keeps the GSD ID in a field of its own, as quotations do.
 */
export function SiteName({
  stored,
  code,
  className,
}: {
  stored: string;
  code?: string;
  className?: string;
}) {
  const { gsdId: inName, name } = splitSiteName(stored);
  const gsdId = code?.trim() || inName;
  return (
    <>
      {gsdId ? (
        <span className="block font-mono text-xs font-normal text-muted-foreground">{gsdId}</span>
      ) : null}
      <span className={cn("block break-words", className)}>{name}</span>
    </>
  );
}
