"use server";

import { revalidatePath } from "next/cache";
import { getSessionContext } from "@/lib/data";
import { type ActionResult, ok, fail } from "@/lib/action-result";
import { canAssignSiteDuty } from "@/lib/roles";
import { bangkokDay } from "@/lib/format";
import { dutyRange, mapLink } from "@/lib/site-duty";
import { notifySiteDuty } from "@/lib/push";

export type SiteDutyInput = {
  id?: string;
  project_code: string;
  site_id: string | null;
  map_url: string;
  /** YYYY-MM-DD, both days included. */
  start_date: string;
  end_date: string;
  notes: string;
  technician_ids: string[];
};

const NOT_ALLOWED = "เฉพาะ Project Manager หรือแอดมินที่มอบหมาย Site-Duty ได้";
const DAY = /^\d{4}-\d{2}-\d{2}$/;

type Ctx = Awaited<ReturnType<typeof getSessionContext>>;

type Stored = {
  id: string;
  project_code: string;
  site_id: string | null;
  map_url: string;
  start_date: string;
  end_date: string;
  sites: { name: string } | null;
  site_duty_technicians: { technician_id: string }[];
};

async function readDuty(ctx: Ctx, id: string): Promise<Stored | null> {
  const { data } = await ctx.supabase
    .from("site_duties")
    .select("id, project_code, site_id, map_url, start_date, end_date, sites(name), site_duty_technicians(technician_id)")
    .eq("id", id)
    .eq("org_id", ctx.org.id)
    .maybeSingle();
  return data as unknown as Stored | null;
}

const crewOf = (d: Stored | null) => (d?.site_duty_technicians ?? []).map((t) => t.technician_id);
const noticeOf = (d: Stored) => ({
  id: d.id,
  projectCode: d.project_code,
  site: d.sites?.name ?? null,
  when: dutyRange(d.start_date, d.end_date),
});
const over = (d: Stored) => d.end_date < bangkokDay(new Date());

function refresh() {
  revalidatePath("/site-duty");
  revalidatePath("/technicians/calendar");
  revalidatePath("/my-jobs", "layout");
  revalidatePath("/activities");
}

/**
 * Takes technicians for a project site, or changes a duty already given. The
 * database does it in one go (save_site_duty, 0079): who may, whether each
 * technician is free on every one of the days, and the lock itself.
 */
export async function saveSiteDuty(input: SiteDutyInput): Promise<ActionResult> {
  const ctx = await getSessionContext();
  if (!canAssignSiteDuty(ctx.isAdmin, ctx.appRoles)) return fail(NOT_ALLOWED);
  if (!input.project_code?.trim()) return fail("กรุณากรอกรหัสโครงการ");
  const link = mapLink(input.map_url ?? "");
  if (!link) return fail("กรุณาวางลิงก์ Google Maps ของไซต์งาน");
  if (!DAY.test(input.start_date) || !DAY.test(input.end_date)) {
    return fail("กรุณาเลือกวันที่เริ่มและวันที่สิ้นสุด");
  }

  const before = input.id ? await readDuty(ctx, input.id) : null;
  const { data: id, error } = await ctx.supabase.rpc("save_site_duty", {
    p_org_id: ctx.org.id,
    p_id: input.id ?? null,
    p_project_code: input.project_code,
    p_site_id: input.site_id || null,
    p_map_url: link,
    p_start: input.start_date,
    p_end: input.end_date,
    p_notes: input.notes ?? "",
    p_technicians: input.technician_ids,
  });
  if (error) return fail(error.message);

  const after = await readDuty(ctx, id as string);
  if (after && !over(after)) {
    const was = crewOf(before);
    const now = crewOf(after);
    const changed =
      !!before &&
      (before.project_code !== after.project_code ||
        before.site_id !== after.site_id ||
        before.map_url !== after.map_url ||
        before.start_date !== after.start_date ||
        before.end_date !== after.end_date);
    const tell = (kind: "assigned" | "changed" | "released", who: string[]) =>
      notifySiteDuty(ctx.org.id, kind, who, noticeOf(after), ctx.userId);
    await Promise.all([
      tell("assigned", now.filter((t) => !was.includes(t))),
      tell("released", was.filter((t) => !now.includes(t))),
      changed ? tell("changed", now.filter((t) => was.includes(t))) : null,
    ]);
  }
  refresh();
  return ok(id as string);
}

/** Calls a duty off: its technicians' queue is open again at once. */
export async function deleteSiteDuty(id: string): Promise<ActionResult> {
  const ctx = await getSessionContext();
  if (!canAssignSiteDuty(ctx.isAdmin, ctx.appRoles)) return fail(NOT_ALLOWED);
  // Read before it goes: afterwards nothing says who was on it.
  const before = await readDuty(ctx, id);
  const { data, error } = await ctx.supabase
    .from("site_duties")
    .delete()
    .eq("id", id)
    .eq("org_id", ctx.org.id)
    .select("id");
  if (error) return fail(error.message);
  if (!data?.length) return fail("ไม่พบรายการนี้ — อาจถูกลบไปแล้ว");
  if (before && !over(before)) {
    await notifySiteDuty(ctx.org.id, "released", crewOf(before), noticeOf(before), ctx.userId);
  }
  refresh();
  return ok();
}
