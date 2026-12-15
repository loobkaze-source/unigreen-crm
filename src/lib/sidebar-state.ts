// Whether the desktop sidebar is folded to an icon rail. Kept in a cookie
// (not localStorage) so the server renders the right width on the first
// paint instead of flashing the full sidebar and then snapping shut.
// Plain module, not "use client": the (app) layout reads the name too.
export const SIDEBAR_COOKIE = "sidebar_collapsed";

/**
 * The media query behind the `desk:` variant in globals.css — the layout with
 * the permanent sidebar. A mouse gets it from 1024px, a touch screen only from
 * 1280px. Script that needs to know which layout is showing asks this, so it
 * can never disagree with the CSS.
 */
export const DESK_QUERY = "(min-width: 80rem), (min-width: 64rem) and (pointer: fine)";

/** Browser-side: remember the choice for a year, for every page. */
export function saveSidebarCollapsed(collapsed: boolean) {
  document.cookie = `${SIDEBAR_COOKIE}=${collapsed ? "1" : "0"}; Path=/; Max-Age=31536000; SameSite=Lax`;
}
