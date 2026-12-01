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

/** Browser-side: remember for a year, sent only to this page. */
export function saveBoardUi(ui: BoardUi) {
  const value = encodeURIComponent(JSON.stringify(ui));
  document.cookie = `${UI_COOKIE}=${value}; Path=/service-board; Max-Age=31536000; SameSite=Lax`;
}
