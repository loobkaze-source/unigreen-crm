// Whether the desktop sidebar is folded to an icon rail. Kept in a cookie
// (not localStorage) so the server renders the right width on the first
// paint instead of flashing the full sidebar and then snapping shut.
// Plain module, not "use client": the (app) layout reads the name too.
export const SIDEBAR_COOKIE = "sidebar_collapsed";

/** Browser-side: remember the choice for a year, for every page. */
export function saveSidebarCollapsed(collapsed: boolean) {
  document.cookie = `${SIDEBAR_COOKIE}=${collapsed ? "1" : "0"}; Path=/; Max-Age=31536000; SameSite=Lax`;
}
