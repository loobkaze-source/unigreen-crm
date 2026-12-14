/**
 * Reads an uploaded .xlsx into rows of strings, on the server. A port of
 * scripts/xlsx-read.mjs, which reads from a path; this reads bytes, so an
 * upload never touches the disk. Dependency-free for the same reason as the
 * script: a whole spreadsheet library is a lot to carry for reading a sheet.
 *
 * Handles what Excel produces once a person has saved the file: shared
 * strings, inline strings, formula results, booleans and numbers (dates come
 * back as Excel serial numbers — see excelSerialToYmd). Blank cells keep their
 * place, so row[i] always lines up with the header at column i.
 *
 * Server only (node:zlib). No "@/" imports, so a plain node script can run it.
 */
import { inflateRawSync } from "node:zlib";

/** Entry name -> bytes for every file in the archive. */
function unzip(buf: Buffer): Map<string, Buffer> {
  // The end-of-central-directory record sits within the last 64KB + 22 bytes.
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error("ไฟล์นี้ไม่ใช่ .xlsx (เปิดไม่ได้)");

  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const out = new Map<string, Buffer>();
  for (let i = 0; i < count; i++) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== 0x02014b50) {
      throw new Error("ไฟล์ .xlsx เสียหาย");
    }
    const method = buf.readUInt16LE(p + 10);
    const compSize = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const localOff = buf.readUInt32LE(p + 42);
    const name = buf.toString("utf8", p + 46, p + 46 + nameLen);
    // The data offset must come from the local header: its lengths can differ
    // from the central directory's.
    const lNameLen = buf.readUInt16LE(localOff + 26);
    const lExtraLen = buf.readUInt16LE(localOff + 28);
    const start = localOff + 30 + lNameLen + lExtraLen;
    const raw = buf.subarray(start, start + compSize);
    out.set(name, method === 0 ? Buffer.from(raw) : inflateRawSync(raw));
    p += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

function unescapeXml(s: string): string {
  return s.replace(/&(#x?[0-9a-fA-F]+|[a-z]+);/g, (m, e: string) => {
    if (e[0] === "#") {
      const code = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : m;
    }
    return ENTITIES[e] ?? m;
  });
}

/** Concatenated text of every <t> in a fragment (rich-text runs included). */
function textOf(fragment: string): string {
  const cleaned = fragment.replace(/<rPh[\s\S]*?<\/rPh>/g, "");
  let out = "";
  for (const m of cleaned.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)) out += unescapeXml(m[1]);
  return out;
}

function parseSharedStrings(xml: string | null): string[] {
  if (!xml) return [];
  const items: string[] = [];
  for (const m of xml.matchAll(/<si(?:\s[^>]*)?>([\s\S]*?)<\/si>|<si\s*\/>/g)) {
    items.push(m[1] === undefined ? "" : textOf(m[1]));
  }
  return items;
}

/** "BC12" -> { col: 55, row: 12 } (1-based). */
function parseRef(ref: string): { col: number; row: number } | null {
  const m = /^([A-Z]+)(\d+)$/.exec(ref);
  if (!m) return null;
  let col = 0;
  for (const ch of m[1]) col = col * 26 + (ch.charCodeAt(0) - 64);
  return { col, row: Number(m[2]) };
}

const attr = (tag: string, name: string) => {
  const m = new RegExp(`\\b${name}="([^"]*)"`).exec(tag);
  return m ? m[1] : null;
};

/** Excel stores dates as days since 1899-12-30. */
export function excelSerialToYmd(n: number): string | null {
  const d = new Date(Date.UTC(1899, 11, 30) + Math.round(n * 86400000));
  return Number.isFinite(d.getTime()) ? d.toISOString().slice(0, 10) : null;
}

function parseSheetXml(xml: string, shared: string[]): string[][] {
  const grid: string[][] = [];
  let maxCol = 0;
  for (const m of xml.matchAll(/<c\s([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
    const tag = m[1];
    const body = m[2] ?? "";
    const at = parseRef(attr(tag, "r") ?? "");
    if (!at) continue;
    const t = attr(tag, "t");
    let value = "";
    if (t === "inlineStr") value = textOf(body);
    else if (t === "s") {
      const v = /<v>([\s\S]*?)<\/v>/.exec(body);
      value = v ? shared[Number(v[1])] ?? "" : "";
    } else if (t === "e") value = "";
    else {
      const v = /<v>([\s\S]*?)<\/v>/.exec(body);
      let raw = v ? unescapeXml(v[1]) : "";
      if (t === "b") raw = raw === "1" ? "TRUE" : raw === "0" ? "FALSE" : raw;
      value = raw;
    }
    (grid[at.row - 1] ??= [])[at.col - 1] = value;
    if (at.col > maxCol) maxCol = at.col;
  }
  return Array.from({ length: grid.length }, (_, r) =>
    Array.from({ length: maxCol }, (_, c) => (grid[r]?.[c] ?? "").toString())
  );
}

/**
 * One sheet of a workbook: the one called `wanted` if there is one, else the
 * first. Trailing blank rows are dropped; blank rows in between are kept, so
 * row numbers still match what the person sees in Excel.
 */
export function readXlsx(
  bytes: Buffer,
  wanted = "ข้อมูล"
): { name: string; sheetNames: string[]; rows: string[][] } {
  const zip = unzip(bytes);
  const text = (name: string) => zip.get(name)?.toString("utf8") ?? null;

  const wbXml = text("xl/workbook.xml");
  if (!wbXml) throw new Error("ไฟล์นี้ไม่ใช่ .xlsx (ไม่พบ workbook)");

  const rels = new Map<string, string>();
  for (const m of (text("xl/_rels/workbook.xml.rels") ?? "").matchAll(/<Relationship\s([^>]*)\/>/g)) {
    const id = attr(m[1], "Id");
    let target = attr(m[1], "Target");
    if (!id || !target) continue;
    if (!target.startsWith("/")) target = `xl/${target.replace(/^\.\//, "")}`;
    rels.set(id, target.replace(/^\//, ""));
  }

  const sheets: { name: string; target: string | undefined }[] = [];
  for (const m of wbXml.matchAll(/<sheet\s([^>]*)\/>/g)) {
    sheets.push({
      name: unescapeXml(attr(m[1], "name") ?? ""),
      target: rels.get(attr(m[1], "r:id") ?? attr(m[1], "id") ?? ""),
    });
  }
  if (!sheets.length) throw new Error("ไฟล์นี้ไม่มีชีตเลย");

  const pick = sheets.find((s) => s.name === wanted) ?? sheets[0];
  const xml = pick.target ? text(pick.target) : null;
  if (!xml) throw new Error(`อ่านชีต “${pick.name}” ไม่ได้`);

  const rows = parseSheetXml(xml, parseSharedStrings(text("xl/sharedStrings.xml")));
  while (rows.length && rows[rows.length - 1].every((c) => c.trim() === "")) rows.pop();
  return { name: pick.name, sheetNames: sheets.map((s) => s.name), rows };
}
