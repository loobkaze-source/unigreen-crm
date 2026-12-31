/**
 * ใบเสนอราคา: its lines, its arithmetic and what a new one starts from.
 * Pure, so the form, the printed sheet and the server all work it out one way.
 */

/** บริษัท เชลล์แห่งประเทศไทย จำกัด. The form is theirs, used for every customer;
 *  only their cases need a quotation before วางบิล (lib/case-billing). */
export const SHELL_TAX_ID = "0100515042462";

export type QuoteLine = {
  product_id: string | null;
  /** The item's number on the price list, printed as "(2.1)" before the name. */
  code: string;
  name: string;
  /** A second line under the name, e.g. how the kilometres were counted. */
  note: string;
  qty: number;
  unit: string;
  unit_price: number;
};

/** Everything a quotation holds, as the form edits it. */
export type QuoteFields = {
  quote_no: string;
  issue_date: string;
  customer_name: string;
  attention: string;
  tel: string;
  mobile: string;
  address: string;
  subject: string;
  station_name: string;
  location_code: string;
  wo_ref: string;
  wo_no: string;
  description: string;
  lines: QuoteLine[];
  discount_pct: number;
  vat_pct: number;
  delivery: string;
  payment: string;
  valid_until: string;
  sale_contact: string;
  sale_phone: string;
  sale_email: string;
  prepared_by: string;
  prepared_title: string;
  /** The profile whose signature is printed, or "" for none. */
  prepared_by_id: string;
  approved_by: string;
  approved_title: string;
  /** The same for the approver. Not in CARRIED: each quotation is approved on
   *  its own, not because the one before it was. */
  approved_by_id: string;
};

/** What the next quotation takes over from the same customer's last one: who it
 *  is addressed to and from, and the terms. Kept in the data, not here: this repository is
 *  public and these are people's names and numbers. */
export const CARRIED = [
  "customer_name",
  "attention",
  "tel",
  "mobile",
  "address",
  "discount_pct",
  "vat_pct",
  "delivery",
  "payment",
  "valid_until",
  "sale_contact",
  "sale_phone",
  "sale_email",
  "prepared_by",
  "prepared_title",
  "prepared_by_id",
  "approved_by",
  "approved_title",
] as const satisfies readonly (keyof QuoteFields)[];

/** What a customer's first quotation takes from the last one to anybody: our
 *  side of it only. Never the addressee, the discount or the terms, which were
 *  agreed with someone else, nor who approves. */
export const CARRIED_SENDER = [
  "sale_contact",
  "sale_phone",
  "sale_email",
  "prepared_by",
  "prepared_title",
  "prepared_by_id",
] as const satisfies readonly (typeof CARRIED)[number][];

const cents = (n: number) => BigInt(Math.round(n * 100));
/** Halves go up, as on paper and in Excel. Never negative here. */
const divRound = (a: bigint, b: bigint) => Number((a * BigInt(2) + b) / (b * BigInt(2)));

/** Quantity × price, in satang. */
const lineSatang = (l: Pick<QuoteLine, "qty" | "unit_price">) =>
  divRound(cents(l.qty) * cents(l.unit_price), BigInt(100));

export const lineAmount = (l: Pick<QuoteLine, "qty" | "unit_price">) => lineSatang(l) / 100;

/**
 * Each figure is rounded from the exact one, not from the rounded figure above
 * it — how the Excel form did it, so a quotation made here comes to the same
 * satang. In whole numbers throughout: these land on half a satang, which
 * floating point rounds either way.
 */
export function quoteTotals(
  lines: Pick<QuoteLine, "qty" | "unit_price">[],
  discountPct: number,
  vatPct: number
) {
  const total = lines.reduce((t, l) => t + BigInt(lineSatang(l)), BigInt(0));
  const whole = BigInt(10000);
  const off = cents(discountPct);
  const vat = cents(vatPct);
  const net = total * (whole - off);
  return {
    total: Number(total) / 100,
    discount: divRound(total * off, whole) / 100,
    net: divRound(net, whole) / 100,
    vat: divRound(net * vat, whole * whole) / 100,
    grand: divRound(net * (whole + vat), whole * whole) / 100,
  };
}

// ---- What the case already says ---------------------------------------------

/** "บจก. ก" → "บริษัท ก จำกัด", with a branch in brackets kept at the end. */
export function fullCompanyName(name: string): string {
  const s = name.trim();
  const m = s.match(/^(บจก|หจก)\.?\s*(.+?)\s*(\([^()]*\))?$/);
  if (!m) return s;
  const branch = m[3] ? ` ${m[3]}` : "";
  return m[1] === "บจก"
    ? `บริษัท ${m[2]} จำกัด${branch}`
    : `ห้างหุ้นส่วนจำกัด ${m[2]}${branch}`;
}

/** The station's Shell location code and name: from "ID10042221 - บจก. …" in
 *  the case's subject, else from the site's own "10042221_…". */
export function stationOf(subject: string, siteName: string): { code: string; name: string } {
  const s = subject.match(/ID\s*(\d{6,})\s*[-–:]?\s*(.*)$/i);
  const t = siteName.match(/^\s*(\d{6,})[_\s-]+(.*)$/);
  return {
    code: s?.[1] ?? t?.[1] ?? "",
    name: fullCompanyName(s?.[2] || t?.[2] || siteName || subject),
  };
}

/**
 * The fault as Shell worded it, which Customer Service pastes at the top of the
 * case after "WF_UNW :", with where it came from behind a slash. Only at the
 * top: further down it is an earlier visit being quoted, with that visit's
 * reference, and the wrong reference on the paper is worse than none.
 */
export function faultOf(note: string): string {
  const line = note.match(/^\s*WF_UNW\s*:\s*([^\n]+)/)?.[1] ?? "";
  return line
    .split(/\s\/\s|\s*eMPlus\s/i)[0]
    .replace(/\s*ตามภาพแนบ\s*$/, "")
    .trim();
}

/** What this month's numbers start with: "UNCL-202612-". */
export const quoteNoPrefix = (day: string) => `UNCL-${day.slice(0, 4)}${day.slice(5, 7)}-`;

/** The number after the highest one used this month, from 0001 each month.
 *  Numbers of any other form (the 26DSQ12-0215 of the old register) are not
 *  part of the series. */
export function nextQuoteNo(day: string, used: readonly string[]): string {
  const prefix = quoteNoPrefix(day);
  const serials = used
    .filter((n) => n.startsWith(prefix) && /^\d+$/.test(n.slice(prefix.length)))
    .map((n) => Number(n.slice(prefix.length)));
  return prefix + String(Math.max(0, ...serials) + 1).padStart(4, "0");
}
