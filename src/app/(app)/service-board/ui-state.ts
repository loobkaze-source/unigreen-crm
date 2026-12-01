/**
 * How the Service Board was last left: which board tab, list or calendar, and
 * which cards were switched off. Kept in a cookie rather than localStorage so
 * the server renders the page already in that state — no flash of the default
 * layout before the saved one takes over.
 *
 * Plain module (no "use client" / "use server"): the page parses it, the view
 * writes it.
 */
export const UI_COOKIE = "service_board_ui";

export const CARDS = [
  { key: "visits", label: "รอบบริการ" },
  { key: "cases", label: "เคส" },
  { key: "workOrders", label: "ใบงาน" },
] as const;
export type CardKey = (typeof CARDS)[number]["key"];

export type BoardUi = {
  /** Board tab; validated against the user's boards by the view. */
  tab: string | null;
  calendar: boolean;
  hidden: CardKey[];
};

export const DEFAULT_UI: BoardUi = { tab: null, calendar: false, hidden: [] };

const isCard = (v: unknown): v is CardKey => CARDS.some((c) => c.key === v);

/** Anything unreadable — old shape, hand-edited, truncated — is the default. */
export function parseBoardUi(raw: string | undefined | null): BoardUi {
  if (!raw) return DEFAULT_UI;
  try {
    const v = JSON.parse(decodeURIComponent(raw)) as Record<string, unknown>;
    return {
      tab: typeof v.tab === "string" ? v.tab : null,
      calendar: v.calendar === true,
      hidden: Array.isArray(v.hidden) ? [...new Set(v.hidden.filter(isCard))] : [],
    };
  } catch {
    return DEFAULT_UI;
  }
}

const CHANGED = "service-board-ui";
/**
 * The last value saved in this page session. Read ahead of the cookie so the
 * board still responds when the browser refuses cookies — it just won't be
 * remembered past this visit.
 */
let latest: string | null = null;

/**
 * Browser-side: remember for a year, sent only to this page, and tell the
 * open page so it re-reads it.
 */
export function saveBoardUi(ui: BoardUi) {
  const value = encodeURIComponent(JSON.stringify(ui));
  latest = value;
  document.cookie = `${UI_COOKIE}=${value}; Path=/service-board; Max-Age=31536000; SameSite=Lax`;
  window.dispatchEvent(new Event(CHANGED));
}

/**
 * The cookie as the browser holds it now — the source of truth once the page
 * is running. The copy the server rendered with can be stale: Back/Forward
 * restores the page from the router cache, rendered before the last change.
 */
export function readBoardUiCookie(): string {
  if (latest !== null) return latest;
  const hit = document.cookie
    .split("; ")
    .find((c) => c.startsWith(`${UI_COOKIE}=`));
  return hit ? hit.slice(UI_COOKIE.length + 1) : "";
}

export function subscribeBoardUi(onChange: () => void) {
  window.addEventListener(CHANGED, onChange);
  return () => window.removeEventListener(CHANGED, onChange);
}
