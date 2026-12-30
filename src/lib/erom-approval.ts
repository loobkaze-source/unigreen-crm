/**
 * ขออนุมัติ EROM: the email that asks a district engineer to approve the
 * quotations of warranty jobs that turned out to be chargeable, worded and laid
 * out as the engineers' office asked for. Pure. Nobody's name or address is
 * written here: this repository is public.
 */

export type EromContact = { id: string; name: string; abbr: string; email: string | null };

export type ApprovalKind = "WF" | "WA";
export type ApprovalStatus = "draft" | "sent" | "approved" | "rejected";

export const APPROVAL_STATUS: Record<ApprovalStatus, string> = {
  draft: "ยังไม่ส่ง",
  sent: "รออนุมัติ",
  approved: "อนุมัติแล้ว",
  rejected: "ไม่อนุมัติ",
};

/** Where each status may go. Back one step undoes a wrong press. */
export const NEXT_STATUS: Record<ApprovalStatus, readonly ApprovalStatus[]> = {
  draft: ["sent"],
  sent: ["approved", "rejected", "draft"],
  approved: ["sent"],
  rejected: ["sent"],
};

export type ApprovalItem = {
  gsd_id: string;
  wo_no: string;
  station_name: string;
  description: string;
  /** Before VAT, after discount. */
  amount: number;
  reason: string;
};

/** A site photo in the email: the heading it stands under and where to read it. */
export type ApprovalPhoto = { heading: string; url: string; turns: number };

/** The first photo under each heading, headings in the order the job has them.
 *  Photos under none are left out: nothing says what they show. */
export function firstPerHeading<T extends { section: string | null }>(photos: readonly T[]): T[] {
  const seen = new Set<string>();
  return photos.filter((p) => {
    const heading = p.section?.trim();
    if (!heading || seen.has(heading)) return false;
    seen.add(heading);
    return true;
  });
}

/** How the engineers' office writes our name. */
const CONTRACTOR = "UNW";

const words = (s: string) => s.toLowerCase().match(/[a-z][a-z-]*/g) ?? [];

/** The one contact these words name, by abbreviation, first name or full name.
 *  None when they name nobody or more than one. */
function named<T extends EromContact>(text: string, contacts: readonly T[]): T | null {
  const said = new Set(words(text));
  const hits = contacts.filter(
    (c) => said.has(c.abbr.toLowerCase()) || said.has(words(c.name)[0] ?? "")
  );
  return hits.length === 1 ? hits[0] : null;
}

/** What the engineer was worked out from. "unclear": the station list, the case
 *  and the quotation do not all name the same person, or the case names someone
 *  who is not in the list. */
export type EromSource = "station" | "case" | "quotation" | "unclear" | "none";

/**
 * Whose job it is: whoever looks after the station, else who the case's text
 * says after "EROM", else who the quotation is addressed to. The addressee is
 * carried over from the last quotation and the station list goes out of date,
 * so where any two disagree none is taken and a person has to choose.
 */
export function eromOf<T extends EromContact>(
  station: T | null,
  note: string,
  attention: string,
  contacts: readonly T[]
): { contact: T | null; source: EromSource } {
  const after = [...note.matchAll(/\bEROM\b[\s:/]*([^\n,/()]{0,40})/gi)].map((m) => m[1]).join(" ");
  const fromNote = named(after, contacts);
  const fromQuote = named(attention, contacts);
  const said = [station, fromNote, fromQuote].filter((c) => c !== null);
  if ((words(after).length && !fromNote) || new Set(said.map((c) => c.id)).size > 1)
    return { contact: null, source: "unclear" };
  if (station) return { contact: station, source: "station" };
  if (fromNote) return { contact: fromNote, source: "case" };
  return fromQuote ? { contact: fromQuote, source: "quotation" } : { contact: null, source: "none" };
}

/** Whether the case's text says it came in as a warranty job (WF_ or WA_). */
export function warrantyKind(note: string): ApprovalKind | null {
  const m = note.match(/\b(WF|WA)_UNW\b/);
  return (m?.[1] as ApprovalKind) ?? null;
}

/** The job as it was ordered, prefix kept: only from the top of the case, since
 *  further down it is an earlier visit being quoted. */
export function orderText(note: string, fallback: string): string {
  return (note.match(/^\s*((?:WF|WA)_UNW\s*:[^\n]*)/)?.[1] ?? fallback).trim();
}

const kindText = (kind: ApprovalKind) => `${kind} to SR (CE07)`;

export const approvalSubject = (kind: ApprovalKind, erom: string) =>
  `FMC_Approve Quotation work completed_${kindText(kind)}_L3(${CONTRACTOR})_EROM (${erom})`;

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "UNW_CE12/CE07_Dec2026/01_ABC". The number is the next one free in the month,
 *  counted over every engineer. */
export function nextBatchName(day: string, abbr: string, used: readonly string[]): string {
  const prefix = `${CONTRACTOR}_CE12/CE07_${MONTHS[Number(day.slice(5, 7)) - 1]}${day.slice(0, 4)}/`;
  const serials = used
    .filter((n) => n.startsWith(prefix))
    .map((n) => parseInt(n.slice(prefix.length), 10))
    .filter(Number.isFinite);
  return `${prefix}${String(Math.max(0, ...serials) + 1).padStart(2, "0")}_${abbr}`;
}

/** Added in satang, so a long list comes to the figure on paper. */
export const approvalTotal = (items: readonly Pick<ApprovalItem, "amount">[]) =>
  items.reduce((t, i) => t + Math.round(i.amount * 100), 0) / 100;

const money = (n: number) =>
  n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const esc = (s: string) =>
  s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

const HEADINGS = [
  "ลำดับที่", "GSD ID", "WO", "ชื่อสถานี", "ROM", "รายละเอียดใบสั่งงาน", "มูลค่า (บาท)", "หมายเหตุ",
];

/** The body, as formatted text to paste into an email and as plain text. */
export function approvalBody(a: {
  kind: ApprovalKind;
  erom: string;
  batchName: string;
  /** `photos` go at the end of the job's row, each `src` ready to stand there. */
  items: readonly (ApprovalItem & { photos?: readonly { heading: string; src: string }[] })[];
}): { html: string; text: string } {
  const intro = [
    `เรียน คุณ ${a.erom}`,
    `ขออนุมัติใบเสนอราคาเพื่อวางบิลงาน ${kindText(a.kind)} จำนวน ${a.items.length} WO เนื่องจากไม่ใช่งานในประกันตามรายการด้านล่าง`,
    `ยอดเงิน ${money(approvalTotal(a.items))} บาท (ไม่รวมภาษี)`,
  ];
  const cells = a.items.map((i, n) => [
    String(n + 1), i.gsd_id, i.wo_no, i.station_name, a.erom, i.description, money(i.amount), i.reason,
  ]);
  const box = "border:1px solid #000;padding:4px 6px;vertical-align:top;";
  const td = (v: string, col: number) =>
    `<td style="${box}${col === 6 ? "text-align:right;white-space:nowrap;" : ""}">${esc(v).replace(/\n/g, "<br>")}</td>`;
  // One column to a heading, at the end of the table. A job done in two visits
  // has two photos under the same one.
  const headings = [...new Set(a.items.flatMap((i) => (i.photos ?? []).map((p) => p.heading)))];
  // No width given: Gmail drops it, so the photos come at the size to be shown.
  const pictures = (n: number) =>
    headings
      .map((h) => {
        const imgs = (a.items[n].photos ?? [])
          .filter((p) => p.heading === h)
          .map((p) => `<img src="${esc(p.src)}" alt="${esc(h)}">`);
        return `<td style="${box}">${imgs.join("<br>")}</td>`;
      })
      .join("");
  const html =
    `<div style="font-family:Tahoma,Arial,sans-serif;font-size:13px;color:#000">` +
    `<p>${esc(intro[0])}</p><p>${esc(intro[1])}<br>${esc(intro[2])}</p>` +
    `<p style="text-align:center;color:#c00;font-size:16px">${esc(a.batchName)}</p>` +
    `<table style="border-collapse:collapse;font-size:12px"><tr>` +
    [...HEADINGS, ...headings].map((h) => `<th style="${box}background:#eee">${esc(h)}</th>`).join("") +
    `</tr>${cells.map((r, n) => `<tr>${r.map(td).join("")}${pictures(n)}</tr>`).join("")}</table></div>`;
  const flat = (v: string) => v.replace(/\s+/g, " ");
  const text = [
    intro[0], "", intro[1], intro[2], "", a.batchName,
    HEADINGS.join("\t"),
    ...cells.map((r) => r.map(flat).join("\t")),
  ].join("\n");
  return { html, text };
}

const ADDRESS = /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/;
export const isAddress = (s: string) => ADDRESS.test(s);
/** "a@x, b@y" as a list. */
export const addresses = (s: string) => s.split(/[\s,;]+/).filter(Boolean);

/** Gmail's compose window with everything but the body, which a link can only
 *  carry as plain text: the table is pasted. */
export const gmailCompose = (to: string, cc: string, subject: string) =>
  `https://mail.google.com/mail/?${new URLSearchParams({ view: "cm", fs: "1", to, cc, su: subject })}`;
