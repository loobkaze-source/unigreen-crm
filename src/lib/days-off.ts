/**
 * Days off for the technicians — holidays for everyone and one person's leave
 * — as read from the Excel file imported on ปฏิทินช่าง.
 *
 * Pure: rows of strings in, checked rows out. The server action does the
 * reading and the saving; this decides what each row means, so it can be run
 * and tested on its own (no "@/" imports, nothing from node).
 */

/** Header names in the template, in order. */
export const DAYS_OFF_HEADERS = {
  start: "วันที่เริ่ม",
  end: "วันที่สิ้นสุด",
  title: "รายการ",
  who: "ช่าง",
} as const;

/** Other spellings a header may arrive in. */
const ALIASES: Record<keyof typeof DAYS_OFF_HEADERS, string[]> = {
  start: ["วันที่เริ่ม", "วันที่", "เริ่ม", "start", "start_date", "date"],
  end: ["วันที่สิ้นสุด", "ถึงวันที่", "สิ้นสุด", "end", "end_date"],
  title: ["รายการ", "ชื่อวันหยุด", "เหตุผล", "หมายเหตุ", "title", "name"],
  who: ["ช่าง", "ชื่อช่าง", "technician", "technicians"],
};

/** The longest stretch one row may cover — the calendar draws no more. */
export const MAX_DAYS_OFF_SPAN = 31;

/** Words in the ช่าง column that mean everyone, same as leaving it blank. */
const EVERYONE = ["ทุกคน", "ทั้งหมด", "all", "everyone"];

export type DaysOffTech = { id: string; name: string; nickname: string | null };

/** One row of the file, checked. */
export type DayOffRow = {
  /** The row number in Excel (the header is row 1). */
  row: number;
  /** YYYY-MM-DD. */
  start: string;
  end: string;
  title: string;
  /** Technician ids, or null for a holiday for everyone. */
  techIds: string[] | null;
  /** The people as written back for the preview: nicknames, or ทุกคน. */
  who: string;
  /** Why the row cannot be saved; absent when it can. */
  error?: string;
};

const norm = (s: string) => s.normalize("NFC").replace(/\s+/g, " ").trim().toLowerCase();

const pad = (n: number) => String(n).padStart(2, "0");

/** A real calendar day as YYYY-MM-DD, or null. */
function ymd(y: number, m: number, d: number): string | null {
  if (y >= 2400) y -= 543; // พ.ศ.
  if (y < 1900 || y > 2200 || m < 1 || m > 12 || d < 1 || d > 31) return null;
  const t = new Date(Date.UTC(y, m - 1, d));
  if (t.getUTCFullYear() !== y || t.getUTCMonth() !== m - 1 || t.getUTCDate() !== d) return null;
  return `${y}-${pad(m)}-${pad(d)}`;
}

/**
 * A date cell to YYYY-MM-DD. Day first, as Thai dates are written:
 * 13-04-2026, 13/4/2569, 13.4.69; also 2026-04-13, and the serial number
 * Excel stores when a cell was typed in as a date. Years above 2400 are
 * Buddhist; two-digit years 50 and up are too (69 = 2569), below 50 are 20xx.
 */
export function parseDayCell(raw: string): string | null {
  const s = raw.trim();
  if (!s) return null;
  if (/^\d+(\.\d+)?$/.test(s)) {
    const n = Number(s);
    if (n > 20000 && n < 80000) {
      const d = new Date(Date.UTC(1899, 11, 30) + Math.round(n) * 86400000);
      return ymd(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
    }
    return null;
  }
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T].*)?$/.exec(s);
  if (m) return ymd(+m[1], +m[2], +m[3]);
  m = /^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2}|\d{4})$/.exec(s);
  if (m) {
    let y = +m[3];
    if (m[3].length === 2) y = y >= 50 ? 2500 + y : 2000 + y;
    return ymd(y, +m[2], +m[1]);
  }
  return null;
}

function daysBetween(a: string, b: string) {
  return Math.round((Date.parse(b) - Date.parse(a)) / 86400000);
}

/**
 * Who a ช่าง cell names. Several people go in one cell separated by commas.
 * Each is matched by full name first, then nickname, then first name — and a
 * name that fits more than one person is refused rather than guessed, with
 * the people it could be.
 */
export function matchTechnicians(
  cell: string,
  techs: DaysOffTech[]
): { ids: string[] | null; who: string; error?: string } {
  const parts = cell
    .split(/[,;\n、]+/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (!parts.length || parts.some((p) => EVERYONE.includes(norm(p)))) {
    return parts.length > 1 && parts.some((p) => !EVERYONE.includes(norm(p)))
      ? { ids: null, who: "", error: "ใส่ “ทุกคน” ปนกับชื่อช่างไม่ได้" }
      : { ids: null, who: "ทุกคน" };
  }
  const ids: string[] = [];
  const shown: string[] = [];
  for (const part of parts) {
    const p = norm(part);
    const tries = [
      techs.filter((t) => norm(t.name) === p),
      techs.filter((t) => t.nickname && norm(t.nickname) === p),
      techs.filter((t) => norm(t.name).split(" ")[0] === p),
    ];
    const hit = tries.find((list) => list.length > 0);
    if (!hit) return { ids: null, who: "", error: `ไม่พบช่าง “${part}”` };
    if (hit.length > 1) {
      return {
        ids: null,
        who: "",
        error: `“${part}” ตรงกับช่างหลายคน (${hit.map((t) => t.name).join(", ")}) — ใส่ชื่อ-นามสกุลแทน`,
      };
    }
    if (!ids.includes(hit[0].id)) {
      ids.push(hit[0].id);
      shown.push(hit[0].nickname || hit[0].name);
    }
  }
  return { ids, who: shown.join(", ") };
}

/**
 * The data rows of a sheet (header first), checked one by one. Blank rows are
 * skipped. Throws when the header does not have the date column at all —
 * that is the wrong file, not a wrong row.
 */
export function parseDaysOffSheet(rows: string[][], techs: DaysOffTech[]): DayOffRow[] {
  if (!rows.length) throw new Error("ไฟล์ว่าง — ไม่มีแม้แต่หัวคอลัมน์");
  const header = rows[0].map(norm);
  const col = (k: keyof typeof DAYS_OFF_HEADERS) =>
    header.findIndex((h) => ALIASES[k].some((a) => norm(a) === h));
  const at = { start: col("start"), end: col("end"), title: col("title"), who: col("who") };
  if (at.start < 0) {
    throw new Error(
      `ไม่พบคอลัมน์ “${DAYS_OFF_HEADERS.start}” ในแถวแรก — ใช้แม่แบบที่ดาวน์โหลดจากหน้านี้`
    );
  }
  const cell = (r: string[], i: number) => (i >= 0 ? (r[i] ?? "").trim() : "");

  const out: DayOffRow[] = [];
  rows.slice(1).forEach((r, i) => {
    const row = i + 2;
    const rawStart = cell(r, at.start);
    const rawEnd = cell(r, at.end);
    const title = cell(r, at.title);
    const rawWho = cell(r, at.who);
    if (!rawStart && !rawEnd && !title && !rawWho) return;

    const base = { row, start: "", end: "", title, techIds: null, who: rawWho || "ทุกคน" };
    const start = parseDayCell(rawStart);
    if (!start) {
      out.push({ ...base, start: rawStart, error: rawStart ? `อ่านวันที่เริ่ม “${rawStart}” ไม่ได้ (ใช้ วว-ดด-ปปปป)` : "ไม่มีวันที่เริ่ม" });
      return;
    }
    const end = rawEnd ? parseDayCell(rawEnd) : start;
    if (!end) {
      out.push({ ...base, start, end: rawEnd, error: `อ่านวันที่สิ้นสุด “${rawEnd}” ไม่ได้ (ใช้ วว-ดด-ปปปป)` });
      return;
    }
    if (end < start) {
      out.push({ ...base, start, end, error: "วันที่สิ้นสุดอยู่ก่อนวันที่เริ่ม" });
      return;
    }
    if (daysBetween(start, end) + 1 > MAX_DAYS_OFF_SPAN) {
      out.push({ ...base, start, end, error: `ยาวเกิน ${MAX_DAYS_OFF_SPAN} วัน — แบ่งเป็นหลายแถว` });
      return;
    }
    const who = matchTechnicians(rawWho, techs);
    if (who.error) {
      out.push({ ...base, start, end, error: who.error });
      return;
    }
    out.push({ row, start, end, title, techIds: who.ids, who: who.who });
  });
  return out;
}
