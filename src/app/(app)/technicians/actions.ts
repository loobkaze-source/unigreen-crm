"use server";

import { revalidatePath } from "next/cache";
import { getSessionContext } from "@/lib/data";
import { type ActionResult, ok, fail } from "@/lib/action-result";
import { displayUsername, USERNAME_DOMAIN } from "@/lib/username";

const realEmail = (email: string | null | undefined) =>
  email && !email.toLowerCase().endsWith(`@${USERNAME_DOMAIN}`) ? email : null;

export type TechnicianInput = {
  id?: string;
  name: string;
  nickname?: string;
  email?: string;
  phone?: string;
  skills?: string[];
  certifications?: string[];
  active?: boolean;
  /** Left out = unchanged; null = no team. */
  team_id?: string | null;
};

type Supabase = Awaited<ReturnType<typeof getSessionContext>>["supabase"];

/** A team id from the browser is only trusted once it is found in this org. */
async function teamInOrg(supabase: Supabase, orgId: string, teamId: string) {
  const { data } = await supabase
    .from("technician_teams")
    .select("id")
    .eq("id", teamId)
    .eq("org_id", orgId)
    .maybeSingle();
  return !!data;
}

export async function saveTechnician(
  input: TechnicianInput
): Promise<ActionResult> {
  const { supabase, org } = await getSessionContext();
  // Edit-only: a technician record always belongs to an admin-created user
  // account. A free-floating row here would be assignable to jobs but unable
  // to sign in, accept work, or appear in /my-jobs.
  if (!input.id) {
    return fail(
      "เพิ่มช่างโดยตรงไม่ได้ — สร้างผู้ใช้ role Technician ที่หน้าผู้ใช้ (แอดมิน) แล้วระบบจะเพิ่มเข้าทะเบียนช่างให้"
    );
  }
  const name = input.name?.trim();
  if (!name) return fail("กรุณากรอกชื่อช่าง");
  if (input.team_id && !(await teamInOrg(supabase, org.id, input.team_id))) {
    return fail("ไม่พบทีมนี้ — อาจถูกลบไปแล้ว ลองโหลดหน้าใหม่");
  }

  const payload = {
    org_id: org.id,
    name,
    nickname: input.nickname?.trim() || null,
    email: input.email?.trim() || null,
    phone: input.phone?.trim() || null,
    skills: input.skills ?? [],
    certifications: input.certifications ?? [],
    active: input.active ?? true,
    ...(input.team_id !== undefined ? { team_id: input.team_id || null } : {}),
  };

  const { data: updated, error } = await supabase
    .from("technicians")
    .update(payload)
    .eq("id", input.id)
    .eq("org_id", org.id)
    .select("id");
  if (error) return fail(error.message);
  if (!updated?.length) return fail("ไม่พบช่างคนนี้ในองค์กรของคุณ");

  revalidatePath("/technicians");
  revalidatePath("/work-orders");
  return ok();
}

/**
 * Create technician records for every user holding the 'Technician' role that
 * isn't already linked to one. Idempotent.
 */
export async function importTechniciansFromUsers(): Promise<ActionResult> {
  const { supabase, org } = await getSessionContext();

  // The two scans are independent — run them together. A failed read must
  // fail the import, not report "success" having imported nobody.
  const [membersRes, existingRes] = await Promise.all([
    supabase
      .from("organization_members")
      .select("user_id")
      .eq("org_id", org.id)
      .contains("app_roles", ["Technician"]),
    supabase
      .from("technicians")
      .select("user_id")
      .eq("org_id", org.id)
      .not("user_id", "is", null),
  ]);
  if (membersRes.error) return fail(membersRes.error.message);
  if (existingRes.error) return fail(existingRes.error.message);
  const userIds = [...new Set((membersRes.data ?? []).map((m) => m.user_id as string))];
  if (!userIds.length) return ok();
  const linked = new Set((existingRes.data ?? []).map((t) => t.user_id as string));

  const toAdd = userIds.filter((id) => !linked.has(id));
  if (!toAdd.length) return ok();

  const { data: profiles, error: pErr } = await supabase
    .from("profiles")
    .select("id, full_name, email")
    .in("id", toAdd);
  if (pErr) return fail(pErr.message);
  const pmap = new Map((profiles ?? []).map((p) => [p.id, p]));

  const rows = toAdd.map((uid) => {
    const p = pmap.get(uid);
    return {
      org_id: org.id,
      user_id: uid,
      name: p?.full_name || displayUsername(p?.email) || "ช่าง",
      email: realEmail(p?.email),
      skills: [] as string[],
      certifications: [] as string[],
      active: true,
    };
  });
  const { error } = await supabase
    .from("technicians")
    .upsert(rows, { onConflict: "org_id,user_id", ignoreDuplicates: true });
  if (error) return fail(error.message);

  revalidatePath("/technicians");
  revalidatePath("/work-orders");
  return ok();
}

export async function deleteTechnician(id: string): Promise<ActionResult> {
  const { supabase, org } = await getSessionContext();
  const { error } = await supabase
    .from("technicians")
    .delete()
    .eq("id", id)
    .eq("org_id", org.id);
  if (error) return fail(error.message);
  revalidatePath("/technicians");
  return ok();
}

// ---------------------------------------------------------------------------
//  Teams (กองช่าง)
// ---------------------------------------------------------------------------

/** Create a team, or rename one when `id` is given. */
export async function saveTeam(input: { id?: string; name: string }): Promise<ActionResult> {
  const { supabase, org } = await getSessionContext();
  const name = input.name?.trim();
  if (!name) return fail("กรุณากรอกชื่อทีม");
  if (name.length > 60) return fail("ชื่อทีมยาวเกินไป");

  let error;
  if (input.id) {
    const res = await supabase
      .from("technician_teams")
      .update({ name })
      .eq("id", input.id)
      .eq("org_id", org.id)
      .select("id");
    error = res.error;
    if (!error && !res.data?.length) return fail("ไม่พบทีมนี้ — อาจถูกลบไปแล้ว");
  } else {
    // New teams go to the end of the row.
    const { data: last } = await supabase
      .from("technician_teams")
      .select("position")
      .eq("org_id", org.id)
      .order("position", { ascending: false })
      .limit(1)
      .maybeSingle();
    const res = await supabase
      .from("technician_teams")
      .insert({ org_id: org.id, name, position: ((last?.position as number) ?? 0) + 1 });
    error = res.error;
  }
  if (error) {
    return fail(error.code === "23505" ? `มีทีมชื่อ "${name}" อยู่แล้ว` : error.message);
  }
  revalidatePath("/technicians");
  return ok();
}

/** Remove a team. Its technicians stay, without a team. */
export async function deleteTeam(id: string): Promise<ActionResult> {
  const { supabase, org } = await getSessionContext();
  const { error } = await supabase
    .from("technician_teams")
    .delete()
    .eq("id", id)
    .eq("org_id", org.id);
  if (error) return fail(error.message);
  revalidatePath("/technicians");
  return ok();
}

/** Put a technician in a team (moving them out of any other), or out of all. */
export async function setTechnicianTeam(
  technicianId: string,
  teamId: string | null
): Promise<ActionResult> {
  const { supabase, org } = await getSessionContext();
  if (teamId && !(await teamInOrg(supabase, org.id, teamId))) {
    return fail("ไม่พบทีมนี้ — อาจถูกลบไปแล้ว ลองโหลดหน้าใหม่");
  }
  const { data, error } = await supabase
    .from("technicians")
    .update({ team_id: teamId })
    .eq("id", technicianId)
    .eq("org_id", org.id)
    .select("id");
  if (error) return fail(error.message);
  if (!data?.length) return fail("ไม่พบช่างคนนี้ในองค์กรของคุณ");
  revalidatePath("/technicians");
  return ok();
}
