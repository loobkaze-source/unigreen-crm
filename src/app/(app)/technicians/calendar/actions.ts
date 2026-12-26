"use server";

import { revalidatePath } from "next/cache";
import { getSessionContext } from "@/lib/data";
import { type ActionResult, ok, fail } from "@/lib/action-result";
import { readXlsx } from "@/lib/xlsx-read";
import {
  MAX_DAYS_OFF_SPAN,
  parseDayCell,
  parseDaysOffSheet,
  type DayOffRow,
} from "@/lib/days-off";

/** The largest upload accepted (Server Actions refuse bodies over 1MB). */
const MAX_BYTES = 900 * 1024;

/** A checked row, marked when every day off it would add is already stored. */
export type DayOffPreviewRow = DayOffRow & { duplicate?: boolean };

/** What saving sends back: the rows, without the preview's extras. */
export type DayOffSave = { start: string; end: string; title: string; techIds: string[] | null };

/** Holidays and leave are an admin's to add and remove; everyone else reads them. */
async function context() {
  const ctx = await getSessionContext();
  if (!ctx.isAdmin) {
    return { ctx, error: "เฉพาะแอดมินเท่านั้นที่แก้ไขวันหยุด/วันลาได้" };
  }
  return { ctx, error: null };
}

const no = (error: string) => ({ ok: false as const, error });

/** "techId|start|end|title" — one stored day off, as the unique key has it. */
const keyOf = (techId: string | null, start: string, end: string, title: string) =>
  `${techId ?? ""}|${start}|${end}|${title}`;

async function existingKeys(
  supabase: Awaited<ReturnType<typeof getSessionContext>>["supabase"],
  orgId: string
) {
  const { data, error } = await supabase
    .from("technician_days_off")
    .select("technician_id, start_date, end_date, title")
    .eq("org_id", orgId);
  if (error) throw new Error(error.message);
  return new Set(
    (data ?? []).map((d) =>
      keyOf(d.technician_id as string | null, d.start_date as string, d.end_date as string, d.title as string)
    )
  );
}

/**
 * Reads an uploaded file and checks every row, saving nothing: the page shows
 * the result and the person decides. Rows already stored are marked, so a
 * file imported twice shows nothing new to add.
 */
export async function previewDaysOff(
  form: FormData
): Promise<{ ok: true; rows: DayOffPreviewRow[] } | { ok: false; error: string }> {
  const { ctx, error } = await context();
  if (error) return { ok: false, error };
  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) return { ok: false, error: "เลือกไฟล์ Excel ก่อน" };
  if (file.size > MAX_BYTES) return { ok: false, error: "ไฟล์ใหญ่เกินไป (เกิน 900KB)" };

  try {
    const sheet = readXlsx(Buffer.from(await file.arrayBuffer()));
    const { data: techs, error: tErr } = await ctx.supabase
      .from("technicians")
      .select("id, name, nickname")
      .eq("org_id", ctx.org.id);
    if (tErr) return { ok: false, error: tErr.message };
    const rows = parseDaysOffSheet(
      sheet.rows,
      (techs ?? []).map((t) => ({
        id: t.id as string,
        name: t.name as string,
        nickname: (t.nickname as string | null) ?? null,
      }))
    );
    if (!rows.length) return { ok: false, error: "ไม่มีรายการในไฟล์ (ชีต “ข้อมูล” ว่าง)" };

    const have = await existingKeys(ctx.supabase, ctx.org.id);
    return {
      ok: true,
      rows: rows.map((r) =>
        r.error
          ? r
          : {
              ...r,
              duplicate: (r.techIds ?? [null]).every((id) => have.has(keyOf(id, r.start, r.end, r.title))),
            }
      ),
    };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "อ่านไฟล์ไม่ได้" };
  }
}

/**
 * Saves checked rows. Nothing from the browser is taken on trust: the dates
 * are checked again, and every technician must be one of this org's. A row
 * naming several people becomes one stored row each; one already stored is
 * skipped.
 */
export async function saveDaysOff(
  rows: DayOffSave[]
): Promise<{ ok: true; added: number; skipped: number } | { ok: false; error: string }> {
  const { ctx, error } = await context();
  if (error) return { ok: false, error };
  if (!Array.isArray(rows) || !rows.length) return { ok: false, error: "ไม่มีรายการให้บันทึก" };
  if (rows.length > 2000) return { ok: false, error: "รายการมากเกินไปในครั้งเดียว (เกิน 2,000)" };

  const { data: techs, error: tErr } = await ctx.supabase
    .from("technicians")
    .select("id")
    .eq("org_id", ctx.org.id);
  if (tErr) return { ok: false, error: tErr.message };
  const inOrg = new Set((techs ?? []).map((t) => t.id as string));

  const toInsert: {
    org_id: string;
    technician_id: string | null;
    start_date: string;
    end_date: string;
    title: string;
  }[] = [];
  const seen = new Set<string>();
  let have: Set<string>;
  try {
    have = await existingKeys(ctx.supabase, ctx.org.id);
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "อ่านรายการเดิมไม่ได้" };
  }
  let skipped = 0;
  for (const r of rows) {
    const start = parseDayCell(String(r.start ?? ""));
    const end = parseDayCell(String(r.end ?? ""));
    if (!start || !end || end < start) return no("มีรายการที่วันที่ไม่ถูกต้อง — ตรวจไฟล์ใหม่");
    if ((Date.parse(end) - Date.parse(start)) / 86400000 + 1 > MAX_DAYS_OFF_SPAN) {
      return no(`มีรายการที่ยาวเกิน ${MAX_DAYS_OFF_SPAN} วัน — ตรวจไฟล์ใหม่`);
    }
    const title = String(r.title ?? "").trim().slice(0, 200);
    const ids = r.techIds === null ? [null] : r.techIds;
    if (!Array.isArray(ids) || !ids.length) return no("มีรายการที่ไม่ระบุช่าง — ตรวจไฟล์ใหม่");
    for (const id of ids) {
      if (id !== null && !inOrg.has(id)) return no("ไม่พบช่างบางคนในองค์กรนี้ — ลองโหลดหน้าใหม่แล้วตรวจไฟล์อีกครั้ง");
      const k = keyOf(id, start, end, title);
      if (have.has(k) || seen.has(k)) {
        skipped++;
        continue;
      }
      seen.add(k);
      toInsert.push({ org_id: ctx.org.id, technician_id: id, start_date: start, end_date: end, title });
    }
  }

  if (toInsert.length) {
    // The unique key stops a double save racing this one from adding twice.
    const { error: iErr } = await ctx.supabase
      .from("technician_days_off")
      .upsert(toInsert, {
        onConflict: "org_id,technician_id,start_date,end_date,title",
        ignoreDuplicates: true,
      });
    if (iErr) return { ok: false, error: iErr.message };
  }
  revalidatePath("/technicians/calendar");
  return { ok: true, added: toInsert.length, skipped };
}

/** Removes one stored day off. */
export async function deleteDayOff(id: string): Promise<ActionResult> {
  const { ctx, error } = await context();
  if (error) return fail(error);
  const { data, error: dErr } = await ctx.supabase
    .from("technician_days_off")
    .delete()
    .eq("id", id)
    .eq("org_id", ctx.org.id)
    .select("id");
  if (dErr) return fail(dErr.message);
  if (!data?.length) return fail("ไม่พบรายการนี้ — อาจถูกลบไปแล้ว");
  revalidatePath("/technicians/calendar");
  return ok();
}
