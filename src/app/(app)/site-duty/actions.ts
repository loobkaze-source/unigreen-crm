"use server";

import { revalidatePath } from "next/cache";
import { getSessionContext } from "@/lib/data";
import { type ActionResult, ok, fail } from "@/lib/action-result";
import { canAssignSiteDuty } from "@/lib/roles";
import { bangkokDay } from "@/lib/format";
import { mapLink, staysLabel, type Stay } from "@/lib/site-duty";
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
  /** Who is there and when; one technician may come and go several times. */
  stays: Stay[];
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
  site_duty_technicians: Stay[];
};

async function readDuty(ctx: Ctx, id: string): Promise<Stored | null> {
  const { data } = await ctx.supabase
    .from("site_duties")
    .select("id, project_code, site_id, map_url, start_date, end_date, sites(name), site_duty_technicians(technician_id, start_date, end_date)")
    .eq("id", id)
    .eq("org_id", ctx.org.id)
    .maybeSingle();
  return data as unknown as Stored | null;
}

const crewOf = (d: Stored | null) => [...new Set((d?.site_duty_technicians ?? []).map((t) => t.technician_id))];
const staysOf = (d: Stored | null, tech: string) =>
  (d?.site_duty_technicians ?? []).filter((s) => s.technician_id === tech);

/** Tells one technician about their own days; nothing once those are over. */
async function tell(ctx: Ctx, kind: "assigned" | "changed" | "released", tech: string, d: Stored) {
  const stays = staysOf(d, tech);
  const today = bangkokDay(new Date());
  if (kind !== "changed" && stays.every((s) => s.end_date < today)) return;
  const notice = {
    id: d.id,
    projectCode: d.project_code,
    site: d.sites?.name ?? null,
    when: `เข้า–ออก ${staysLabel(stays)}`,
  };
  await notifySiteDuty(ctx.org.id, kind, [tech], notice, ctx.userId);
}

function refresh() {
  revalidatePath("/site-duty");
  revalidatePath("/technicians/calendar");
  revalidatePath("/my-jobs", "layout");
  revalidatePath("/activities");
}

/**
 * Takes technicians for a project site, or changes a duty already given. The
 * database does it in one go (save_site_duty_stays, 0084): who may, whether
 * each technician is free on every day of their stays, and the lock itself.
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
  if (!input.stays?.every((s) => DAY.test(s.start_date) && DAY.test(s.end_date))) {
    return fail("กรุณาเลือกวันเข้าและวันออกของช่างให้ครบ");
  }

  const before = input.id ? await readDuty(ctx, input.id) : null;
  const { data: id, error } = await ctx.supabase.rpc("save_site_duty_stays", {
    p_org_id: ctx.org.id,
    p_id: input.id ?? null,
    p_project_code: input.project_code,
    p_site_id: input.site_id || null,
    p_map_url: link,
    p_start: input.start_date,
    p_end: input.end_date,
    p_notes: input.notes ?? "",
    p_stays: input.stays.map(({ technician_id, start_date, end_date }) => ({ technician_id, start_date, end_date })),
  });
  if (error) return fail(error.message);

  const after = await readDuty(ctx, id as string);
  if (after) {
    const was = crewOf(before);
    const now = crewOf(after);
    // The dates are each technician's own: another's moving is no news to them.
    const place =
      !!before &&
      (before.project_code !== after.project_code ||
        before.site_id !== after.site_id ||
        before.map_url !== after.map_url);
    const today = bangkokDay(new Date());
    const live = (d: Stored | null, t: string) => staysOf(d, t).some((s) => s.end_date >= today);
    await Promise.all([
      ...now.filter((t) => !was.includes(t)).map((t) => tell(ctx, "assigned", t, after)),
      ...was.filter((t) => !now.includes(t)).map((t) => tell(ctx, "released", t, before!)),
      ...now
        .filter((t) => was.includes(t) && (live(before, t) || live(after, t)))
        .filter((t) => place || staysLabel(staysOf(before, t)) !== staysLabel(staysOf(after, t)))
        .map((t) => tell(ctx, "changed", t, after)),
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
  if (before) await Promise.all(crewOf(before).map((t) => tell(ctx, "released", t, before)));
  refresh();
  return ok();
}
