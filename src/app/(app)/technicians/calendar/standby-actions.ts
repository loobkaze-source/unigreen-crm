"use server";

import { revalidatePath } from "next/cache";
import { getSessionContext } from "@/lib/data";
import { type ActionResult, ok, fail } from "@/lib/action-result";
import { fmtDate } from "@/lib/format";
import { canSetStandby } from "@/lib/roles";
import { MAX_STANDBY_DAYS } from "@/lib/standby";

const NOT_ALLOWED = "เฉพาะแอดมินหรือผู้จ่ายงานเท่านั้นที่กำหนด Stand by ได้";

/** A real calendar day written YYYY-MM-DD. */
const isDay = (v: unknown): v is string =>
  typeof v === "string" &&
  /^\d{4}-\d{2}-\d{2}$/.test(v) &&
  !Number.isNaN(Date.parse(v)) &&
  new Date(v).toISOString().startsWith(v);

function refresh() {
  revalidatePath("/technicians/calendar");
  revalidatePath("/my-jobs", "layout");
}

/**
 * Puts technicians on stand by for a stretch of days, all of them or none.
 * Someone on leave on any of those days is not ready to go, and someone
 * already standing by would be there twice, so either is refused by name.
 */
export async function addStandby(input: {
  technicianIds: string[];
  start: string;
  end: string;
  note: string;
}): Promise<ActionResult> {
  const { supabase, org, isAdmin, appRoles } = await getSessionContext();
  if (!canSetStandby(isAdmin, appRoles)) return fail(NOT_ALLOWED);

  const ids = Array.isArray(input.technicianIds) ? [...new Set(input.technicianIds)] : [];
  const { start, end } = input;
  if (!ids.length) return fail("เลือกช่างอย่างน้อย 1 คน");
  if (!isDay(start) || !isDay(end)) return fail("ระบุวันที่เริ่มและวันที่สิ้นสุด");
  if (end < start) return fail("วันที่สิ้นสุดอยู่ก่อนวันที่เริ่ม");
  if ((Date.parse(end) - Date.parse(start)) / 86400000 + 1 > MAX_STANDBY_DAYS) {
    return fail(`Stand by ครั้งหนึ่งยาวได้ไม่เกิน ${MAX_STANDBY_DAYS} วัน`);
  }

  const [techRes, leaveRes, standbyRes] = await Promise.all([
    supabase.from("technicians").select("id, name, nickname").eq("org_id", org.id).in("id", ids),
    supabase
      .from("technician_days_off")
      .select("technician_id, start_date, end_date")
      .eq("org_id", org.id)
      .in("technician_id", ids)
      .lte("start_date", end)
      .gte("end_date", start),
    supabase
      .from("technician_standby")
      .select("technician_id, start_date, end_date")
      .eq("org_id", org.id)
      .in("technician_id", ids)
      .lte("start_date", end)
      .gte("end_date", start),
  ]);
  for (const r of [techRes, leaveRes, standbyRes]) if (r.error) return fail(r.error.message);
  const names = new Map(
    (techRes.data ?? []).map((t) => [t.id as string, ((t.nickname as string | null) || t.name) as string])
  );
  if (names.size !== ids.length) return fail("ไม่พบช่างบางคนในองค์กรนี้ — ลองโหลดหน้าใหม่");

  const clashes = [
    ...(leaveRes.data ?? []).map((r) => ({ ...r, what: "ลา" })),
    ...(standbyRes.data ?? []).map((r) => ({ ...r, what: "Stand by อยู่แล้ว" })),
  ].map((r) => {
    const from = fmtDate(r.start_date as string);
    const to = fmtDate(r.end_date as string);
    return `${names.get(r.technician_id as string)} ${r.what} ${from === to ? from : `${from} – ${to}`}`;
  });
  if (clashes.length) return fail(`บันทึกไม่ได้: ${clashes.join(", ")}`);

  const note = String(input.note ?? "").trim().slice(0, 200);
  const { error } = await supabase.from("technician_standby").insert(
    ids.map((technician_id) => ({ org_id: org.id, technician_id, start_date: start, end_date: end, note }))
  );
  if (error) return fail(error.message);
  refresh();
  return ok();
}

/** Takes one stretch of stand by out. */
export async function deleteStandby(id: string): Promise<ActionResult> {
  const { supabase, org, isAdmin, appRoles } = await getSessionContext();
  if (!canSetStandby(isAdmin, appRoles)) return fail(NOT_ALLOWED);
  const { data, error } = await supabase
    .from("technician_standby")
    .delete()
    .eq("id", id)
    .eq("org_id", org.id)
    .select("id");
  if (error) return fail(error.message);
  if (!data?.length) return fail("ไม่พบรายการนี้ — อาจถูกลบไปแล้ว");
  refresh();
  return ok();
}
