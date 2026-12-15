import Link from "next/link";
import { MapPin, X } from "lucide-react";

/**
 * "You are looking at one site's records" — said once, at the top, with the
 * way out.
 *
 * A list opened from a site's page shows only that site, because that is the
 * question that was being asked there. But a filter nobody can see is a list
 * that looks broken — three warranties where there should be sixty — so the
 * narrowing is announced, and one click widens it back.
 */
export function ScopeBanner({ siteName, allHref }: { siteName: string; allHref: string }) {
  return (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-primary/30 bg-accent px-4 py-2.5 text-sm">
      {/* The banner still wraps, so a long site name stays readable and the
          link drops under it; the name only truncates once it alone is wider
          than the banner. */}
      <span className="inline-flex min-w-0 items-center gap-2">
        <MapPin className="h-4 w-4 shrink-0 text-primary" />
        {/* title: once it is cut short, a mouse can still read the full name. */}
        <span className="truncate" title={`แสดงเฉพาะไซต์ ${siteName}`}>
          แสดงเฉพาะไซต์ <span className="font-medium">{siteName}</span>
        </span>
      </span>
      {/* The one way out of a filter nobody chose, so it gets a full-size
          target. The negative margins take most of that back, so the banner
          stays its height for a mouse and grows only a little under a thumb. */}
      <Link
        href={allHref}
        className="-my-2 -mr-2 inline-flex min-h-(--control-h) shrink-0 items-center gap-1 rounded-md px-2 text-xs font-medium text-primary hover:underline active:bg-primary/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <X className="h-3.5 w-3.5" /> ดูทั้งหมด
      </Link>
    </div>
  );
}
