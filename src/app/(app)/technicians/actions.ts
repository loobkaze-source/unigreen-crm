"use server";

import { onRoster } from "@/lib/roles";
import { projectEngineerIds } from "@/lib/project-engineers";
import { revalidatePath } from "next/cache";
import { getSessionContext } from "@/lib/data";
import { type ActionResult, ok, fail } from "@/lib/action-result";
import { isTechColor } from "@/lib/technician-colors";
import { isRegion, REGIONS } from "@/lib/thai-region";

export type TechnicianInput = {
  id?: string;
  name: string;
  nickname?: string;
  email?: string;
  phone?: string;
  skills?: string[];
  certifications?: string[];
  active?: boolean;
  /** Every team they are in. Left out = unchanged. */
  team_ids?: string[];
  /** One of TECH_COLORS. Left out = unchanged. */
  color?: string;
  /** Zone codes they cover (ช่างเขต). Left out = unchanged. */
  zones?: string[];
};

/** Known zones only, each once, in the order they are listed. */
const tidyZones = (zones: string[]) =>
  REGIONS.map((z) => z.value).filter((z) => zones.includes(z));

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

/** A team is how service jobs are given out, and these are not sent on them. */
const NO_TEAM_FOR_PE = "Project Engineer อยู่ในทีมช่างไม่ได้ — มอบหมายงานโครงการได้ที่เมนู มอบหมาย Site-Duty";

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
  if (input.color !== undefined && !isTechColor(input.color)) {
    return fail("เลือกสีจากชุดสีที่มีให้");
  }
  if (input.zones && !input.zones.every(isRegion)) return fail("ไม่รู้จักรหัสเขตที่เลือก");
  if (input.active !== false) {
    const { data: row } = await supabase
      .from("technicians")
      .select("user_id")
      .eq("id", input.id)
      .eq("org_id", org.id)
      .maybeSingle();
    if (row?.user_id) {
      const { data: member } = await supabase
        .from("organization_members")
        .select("app_roles")
        .eq("org_id", org.id)
        .eq("user_id", row.user_id)
        .maybeSingle();
      if (!onRoster(member?.app_roles as string[] | null)) {
        return fail(
          "ผู้ใช้นี้ไม่มีบทบาท Technician หรือ Project Engineer แล้ว จึงตั้งเป็น \"ใช้งาน\" ไม่ได้ — ให้บทบาทที่หน้าผู้ใช้ก่อน (ระบบจะเปิดใช้งานให้เอง)"
        );
      }
    }
  }
  const teamIds = input.team_ids && [...new Set(input.team_ids.filter(Boolean))];
  if (teamIds) {
    const found = await Promise.all(teamIds.map((id) => teamInOrg(supabase, org.id, id)));
    if (teamIds.length && (await projectEngineerIds(supabase, org.id)).has(input.id)) return fail(NO_TEAM_FOR_PE);
    if (found.includes(false)) return fail("ไม่พบทีมที่เลือก — อาจถูกลบไปแล้ว ลองโหลดหน้าใหม่");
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
    ...(input.color !== undefined ? { color: input.color } : {}),
    ...(input.zones ? { zones: tidyZones(input.zones) } : {}),
  };

  const { data: updated, error } = await supabase
    .from("technicians")
    .update(payload)
    .eq("id", input.id)
    .eq("org_id", org.id)
    .select("id");
  if (error) return fail(error.message);
  if (!updated?.length) return fail("ไม่พบช่างคนนี้ในองค์กรของคุณ");

  if (teamIds) {
    let leave = supabase
      .from("technician_team_members")
      .delete()
      .eq("technician_id", input.id)
      .eq("org_id", org.id);
    if (teamIds.length) leave = leave.not("team_id", "in", `(${teamIds.join(",")})`);
    const { error: lErr } = await leave;
    if (lErr) return fail("บันทึกข้อมูลช่างแล้ว แต่ปรับทีมไม่สำเร็จ: " + lErr.message);
    if (teamIds.length) {
      const technician_id = input.id;
      const { error: jErr } = await supabase.from("technician_team_members").upsert(
        teamIds.map((team_id) => ({ org_id: org.id, team_id, technician_id })),
        { onConflict: "team_id,technician_id", ignoreDuplicates: true }
      );
      if (jErr) return fail("บันทึกข้อมูลช่างแล้ว แต่ปรับทีมไม่สำเร็จ: " + jErr.message);
    }
  }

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

/** Make a technician a ช่างเขต of a zone, or take them off it. Their other
 *  zones are left alone. */
export async function setTechnicianZone(
  technicianId: string,
  zone: string,
  member: boolean
): Promise<ActionResult> {
  if (!isRegion(zone)) return fail("ไม่รู้จักรหัสเขตที่เลือก");
  const { supabase, org } = await getSessionContext();
  const { data: tech, error: rErr } = await supabase
    .from("technicians")
    .select("zones")
    .eq("id", technicianId)
    .eq("org_id", org.id)
    .maybeSingle();
  if (rErr) return fail(rErr.message);
  if (!tech) return fail("ไม่พบช่างคนนี้ในองค์กรของคุณ");
  const rest = ((tech.zones as string[] | null) ?? []).filter((z) => z !== zone);
  const { data, error } = await supabase
    .from("technicians")
    .update({ zones: tidyZones(member ? [...rest, zone] : rest) })
    .eq("id", technicianId)
    .eq("org_id", org.id)
    .select("id");
  if (error) return fail(error.message);
  if (!data?.length) return fail("ไม่พบช่างคนนี้ในองค์กรของคุณ");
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

/** Name a team's หัวหน้าทีม, or (null) leave it without one. */
export async function setTeamLeader(
  teamId: string,
  technicianId: string | null
): Promise<ActionResult> {
  const { supabase, org } = await getSessionContext();
  if (technicianId) {
    const [{ data: member }, { data: tech }] = await Promise.all([
      supabase
        .from("technician_team_members")
        .select("id")
        .eq("technician_id", technicianId)
        .eq("team_id", teamId)
        .eq("org_id", org.id)
        .maybeSingle(),
      supabase
        .from("technicians")
        .select("active")
        .eq("id", technicianId)
        .eq("org_id", org.id)
        .maybeSingle(),
    ]);
    if (!member || !tech) return fail("ช่างคนนี้ไม่ได้อยู่ในทีมนี้แล้ว — ลองโหลดหน้าใหม่");
    if (!tech.active) return fail("ช่างที่พักงานอยู่เป็นหัวหน้าทีมไม่ได้");
  }
  const { data, error } = await supabase
    .from("technician_teams")
    .update({ leader_id: technicianId })
    .eq("id", teamId)
    .eq("org_id", org.id)
    .select("id");
  if (error) return fail(error.message);
  if (!data?.length) return fail("ไม่พบทีมนี้ — อาจถูกลบไปแล้ว");
  revalidatePath("/technicians");
  return ok();
}

/** Put a technician in a team, or take them out of it. Their other teams are
 *  left alone. A leader taken out stops leading: the database sees to it (0077). */
export async function setTeamMember(
  teamId: string,
  technicianId: string,
  member: boolean
): Promise<ActionResult> {
  const { supabase, org } = await getSessionContext();
  if (member) {
    const [engineers, team, { data: tech }] = await Promise.all([
      projectEngineerIds(supabase, org.id),
      teamInOrg(supabase, org.id, teamId),
      supabase
        .from("technicians")
        .select("id")
        .eq("id", technicianId)
        .eq("org_id", org.id)
        .maybeSingle(),
    ]);
    if (!team) return fail("ไม่พบทีมนี้ — อาจถูกลบไปแล้ว ลองโหลดหน้าใหม่");
    if (!tech) return fail("ไม่พบช่างคนนี้ในองค์กรของคุณ");
    if (engineers.has(technicianId)) return fail(NO_TEAM_FOR_PE);
  }
  const { error } = member
    ? await supabase
        .from("technician_team_members")
        .upsert(
          { org_id: org.id, team_id: teamId, technician_id: technicianId },
          { onConflict: "team_id,technician_id", ignoreDuplicates: true }
        )
    : await supabase
        .from("technician_team_members")
        .delete()
        .eq("team_id", teamId)
        .eq("technician_id", technicianId)
        .eq("org_id", org.id);
  if (error) return fail(error.message);
  revalidatePath("/technicians");
  return ok();
}
