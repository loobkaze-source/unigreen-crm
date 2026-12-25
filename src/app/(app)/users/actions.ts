"use server";

import { revalidatePath } from "next/cache";
import { getSessionContext } from "@/lib/data";
import { createAdminClient } from "@/lib/supabase/admin";
import { type ActionResult, ok, fail } from "@/lib/action-result";
import { USER_ROLES, hasRole, onRoster, primaryRole } from "@/lib/roles";
import { toAuthEmail, isValidLoginId, displayUsername, USERNAME_DOMAIN } from "@/lib/username";
import { tempPasswordProblem } from "@/lib/temp-password";

const isRole = (v: string) =>
  USER_ROLES.includes(v as (typeof USER_ROLES)[number]) ? v : null;
/** Keep only known roles, de-duplicated and in USER_ROLES order. */
const cleanRoles = (v: readonly string[] | undefined) => {
  const set = new Set((v ?? []).filter((r): r is string => Boolean(isRole(r))));
  return USER_ROLES.filter((r) => set.has(r)) as string[];
};

/** Only owners/admins may manage the team. */
async function requireAdmin() {
  const ctx = await getSessionContext();
  if (!ctx.isAdmin) return { ctx, error: "เฉพาะแอดมินเท่านั้น" as const };
  return { ctx, error: null };
}

/** Create/link a technician record for a user whose role puts them on the roster (idempotent).
 *  Returns an error message, or null on success. */
async function ensureTechnician(
  supabase: Awaited<ReturnType<typeof getSessionContext>>["supabase"],
  orgId: string,
  userId: string
): Promise<string | null> {
  const { data: prof } = await supabase
    .from("profiles")
    .select("full_name, email")
    .eq("id", userId)
    .maybeSingle();
  const email =
    prof?.email && !String(prof.email).toLowerCase().endsWith(`@${USERNAME_DOMAIN}`)
      ? prof.email
      : null;
  const { error } = await supabase.from("technicians").upsert(
    {
      org_id: orgId,
      user_id: userId,
      name: prof?.full_name || displayUsername(prof?.email) || "ช่าง",
      email,
      skills: [],
      active: true,
    },
    { onConflict: "org_id,user_id", ignoreDuplicates: true }
  );
  return error?.message ?? null;
}

export async function updateMember(
  memberId: string,
  appRoles: string[]
): Promise<ActionResult> {
  const { ctx, error } = await requireAdmin();
  if (error) return fail(error);
  const roles = cleanRoles(appRoles);
  if (roles.length === 0) return fail("กรุณาเลือกบทบาทอย่างน้อย 1 อย่าง");
  const primary = primaryRole(roles);
  const membershipRole = primary === "admin" ? "admin" : "member";
  // The roles before this change, to tell a roster role newly given from
  // one they already had (see the roster step below).
  const { data: before } = await ctx.supabase
    .from("organization_members")
    .select("app_roles")
    .eq("id", memberId)
    .eq("org_id", ctx.org.id)
    .maybeSingle();
  const wasOnRoster = onRoster(before?.app_roles as string[] | null);
  // .select() returns the touched rows, so an update that matched nothing
  // (wrong id, or the owner shielded by .neq) is reported instead of being
  // silently claimed as success. It also hands back user_id for the
  // technician-roster step without a second lookup.
  const { data: updated, error: e } = await ctx.supabase
    .from("organization_members")
    .update({
      app_roles: roles,
      app_role: primary,
      role: membershipRole,
    })
    .eq("id", memberId)
    .eq("org_id", ctx.org.id)
    .neq("role", "owner")
    .select("user_id");
  if (e) return fail(e.message);
  if (!updated?.length)
    return fail("ไม่พบสมาชิก หรือเป็นเจ้าของระบบ (แก้ไขบทบาทเจ้าของไม่ได้)");

  const memberUserId = updated[0].user_id as string | null;
  if (onRoster(roles) && memberUserId) {
    const techErr = await ensureTechnician(ctx.supabase, ctx.org.id, memberUserId);
    if (techErr)
      return fail("บันทึกบทบาทแล้ว แต่เพิ่มเข้าทะเบียนช่างไม่สำเร็จ: " + techErr);
    // Given the role back: back to work. Someone who already held it keeps
    // whatever the roster says — พักงาน can also mean on leave.
    if (!wasOnRoster) {
      const { error: aErr } = await ctx.supabase
        .from("technicians")
        .update({ active: true })
        .eq("org_id", ctx.org.id)
        .eq("user_id", memberUserId);
      if (aErr) return fail("บันทึกบทบาทแล้ว แต่เปิดใช้งานในทะเบียนช่างไม่สำเร็จ: " + aErr.message);
    }
    // A Project Engineer is not sent on service jobs, and a team is how those
    // are given out: turned from technician into one, they leave their teams.
    if (!hasRole(roles, "Technician")) {
      const { data: tech, error: rErr } = await ctx.supabase
        .from("technicians")
        .select("id")
        .eq("org_id", ctx.org.id)
        .eq("user_id", memberUserId)
        .maybeSingle();
      const { error: lErr } = tech
        ? await ctx.supabase
            .from("technician_team_members")
            .delete()
            .eq("org_id", ctx.org.id)
            .eq("technician_id", tech.id)
        : { error: rErr };
      if (lErr) return fail("บันทึกบทบาทแล้ว แต่นำออกจากทีมช่างไม่สำเร็จ: " + lErr.message);
    }
  } else if (memberUserId) {
    // Not a technician any more: their row stays (past jobs point at it) but
    // goes to พักงาน, so they drop out of assigning and the calendar.
    const { error: sErr } = await ctx.supabase
      .from("technicians")
      .update({ active: false })
      .eq("org_id", ctx.org.id)
      .eq("user_id", memberUserId)
      .eq("active", true);
    if (sErr) return fail("บันทึกบทบาทแล้ว แต่ตั้งช่างเป็นพักงานไม่สำเร็จ: " + sErr.message);
  }

  revalidatePath("/users");
  revalidatePath("/technicians");
  return ok();
}

/** Admin creates a user directly with an initial password (username or email). */
export async function createUser(input: {
  username: string;
  fullName: string;
  password: string;
  appRoles: string[];
}): Promise<ActionResult> {
  const { ctx, error } = await requireAdmin();
  if (error) return fail(error);

  if (!isValidLoginId(input.username))
    return fail("ชื่อผู้ใช้ไม่ถูกต้อง (ใช้ตัวอักษร/ตัวเลข . _ - อย่างน้อย 2 ตัว หรือกรอกอีเมล)");
  const email = toAuthEmail(input.username);
  const pwProblem = tempPasswordProblem(input.password);
  if (pwProblem) return fail(pwProblem);

  let admin;
  try {
    admin = createAdminClient();
  } catch (e) {
    return fail(e instanceof Error ? e.message : "ตั้งค่า service key ไม่ถูกต้อง");
  }

  const roles = cleanRoles(input.appRoles);
  if (roles.length === 0) return fail("กรุณาเลือกบทบาทอย่างน้อย 1 อย่าง");
  const role = primaryRole(roles);

  // Pre-create an invite so the signup trigger routes the new account into this
  // org with the right roles (and satisfies invite-only signup). Departments
  // are gone — everyone sees every board — so the invite carries none.
  // Remember what was there so a failed create restores it instead of
  // destroying a pending invite someone else set up.
  const { data: prevInvite, error: prevErr } = await ctx.supabase
    .from("invites")
    .select("app_role, app_roles")
    .eq("org_id", ctx.org.id)
    .eq("email", email)
    .maybeSingle();
  if (prevErr) return fail(prevErr.message);
  const { error: invErr } = await ctx.supabase.from("invites").upsert(
    { org_id: ctx.org.id, email, app_role: role, app_roles: roles, department: null },
    { onConflict: "org_id,email" }
  );
  if (invErr) return fail(invErr.message);

  const { data, error: e } = await admin.auth.admin.createUser({
    email,
    password: input.password,
    email_confirm: true,
    user_metadata: { full_name: input.fullName.trim() || email.split("@")[0] },
  });
  if (e) {
    if (prevInvite) {
      await ctx.supabase.from("invites").upsert(
        { org_id: ctx.org.id, email, ...prevInvite },
        { onConflict: "org_id,email" }
      );
    } else {
      await ctx.supabase.from("invites").delete().eq("org_id", ctx.org.id).eq("email", email);
    }
    return fail(/already|exists|registered/i.test(e.message) ? "อีเมลนี้มีบัญชีอยู่แล้ว" : e.message);
  }

  // Force a password change on first login.
  if (data.user) {
    const { error: flagErr } = await admin
      .from("profiles")
      .update({ must_change_password: true })
      .eq("id", data.user.id);
    if (flagErr) {
      revalidatePath("/users");
      return fail(
        "สร้างผู้ใช้สำเร็จ แต่ตั้งค่าบังคับเปลี่ยนรหัสผ่านไม่สำเร็จ: " + flagErr.message
      );
    }
    // A Technician or Project Engineer also joins the technician roster — whichever of their
    // roles it is, as updateMember already does.
    if (onRoster(roles)) {
      const techErr = await ensureTechnician(ctx.supabase, ctx.org.id, data.user.id);
      if (techErr) {
        revalidatePath("/users");
        return fail("สร้างผู้ใช้สำเร็จ แต่เพิ่มเข้าทะเบียนช่างไม่สำเร็จ: " + techErr);
      }
    }
  } else {
    // No error but no user either — the account state is unknown, and the
    // must-change-password flag was never set. Don't report success.
    revalidatePath("/users");
    return fail("สร้างผู้ใช้ไม่สำเร็จ (ระบบไม่ส่งข้อมูลบัญชีกลับมา) — ลองใหม่อีกครั้ง");
  }
  revalidatePath("/users");
  revalidatePath("/technicians");
  return ok();
}

/** Admin resets a member's password to a new temp value; forces a change. */
export async function resetUserPassword(
  memberId: string,
  newPassword: string
): Promise<ActionResult> {
  const { ctx, error } = await requireAdmin();
  if (error) return fail(error);
  const pwProblem = tempPasswordProblem(newPassword);
  if (pwProblem) return fail(pwProblem);

  // The owner's password cannot be reset by an admin — that would let any
  // admin take over the owner's account through the service-role client.
  const { data: mem, error: memErr } = await ctx.supabase
    .from("organization_members")
    .select("user_id, role")
    .eq("id", memberId)
    .eq("org_id", ctx.org.id)
    .maybeSingle();
  if (memErr) return fail(memErr.message);
  if (!mem?.user_id) return fail("ไม่พบสมาชิก");
  if (mem.role === "owner")
    return fail("รีเซ็ตรหัสผ่านของเจ้าของระบบไม่ได้ — เจ้าของต้องเปลี่ยนเองที่หน้า Account");

  let admin;
  try {
    admin = createAdminClient();
  } catch (e) {
    return fail(e instanceof Error ? e.message : "ตั้งค่า service key ไม่ถูกต้อง");
  }

  const { error: e } = await admin.auth.admin.updateUserById(mem.user_id as string, {
    password: newPassword,
  });
  if (e) return fail(e.message);
  const { error: flagErr } = await admin
    .from("profiles")
    .update({ must_change_password: true })
    .eq("id", mem.user_id);
  revalidatePath("/users");
  if (flagErr)
    return fail(
      "เปลี่ยนรหัสผ่านแล้ว แต่ตั้งค่าบังคับเปลี่ยนรหัสผ่านไม่สำเร็จ: " + flagErr.message
    );
  return ok();
}

/**
 * Admin corrects who a member is: their name, and the name they sign in with.
 *
 * `username` is left out when it is not being changed. The login is an email
 * under the hood (`name@unicloud.local`), so changing it changes the auth
 * email, and the copy on the profile the users list reads. Everything else —
 * jobs, roles, the technician roster, history — hangs on the user id, which
 * does not change, and the password stays as it was.
 *
 * Every step can be run again: if one fails, saving the same form a second
 * time picks up where it stopped.
 */
export async function editMember(
  memberId: string,
  input: { fullName: string; username?: string }
): Promise<ActionResult> {
  const { ctx, error } = await requireAdmin();
  if (error) return fail(error);

  // Both checked before anything is written.
  const fullName = input.fullName.trim();
  if (!fullName) return fail("กรุณากรอกชื่อ-นามสกุล");
  if (fullName.length > 100) return fail("ชื่อ-นามสกุลยาวเกินไป (ไม่เกิน 100 ตัวอักษร)");
  if (input.username !== undefined && !isValidLoginId(input.username))
    return fail("ชื่อผู้ใช้ไม่ถูกต้อง (ใช้ตัวอักษร/ตัวเลข . _ - อย่างน้อย 2 ตัว หรือกรอกอีเมล)");
  const email = input.username === undefined ? null : toAuthEmail(input.username);

  // The service-role client below ignores RLS, so this lookup is what keeps
  // the change inside the admin's own org. The owner's login is off limits,
  // as with a password reset: it is also what the import scripts look up.
  const { data: mem, error: memErr } = await ctx.supabase
    .from("organization_members")
    .select("user_id, role")
    .eq("id", memberId)
    .eq("org_id", ctx.org.id)
    .maybeSingle();
  if (memErr) return fail(memErr.message);
  if (!mem?.user_id) return fail("ไม่พบสมาชิก");
  if (email && mem.role === "owner") return fail("เปลี่ยนชื่อผู้ใช้ของเจ้าของระบบไม่ได้");

  let admin;
  try {
    admin = createAdminClient();
  } catch (e) {
    return fail(e instanceof Error ? e.message : "ตั้งค่า service key ไม่ถูกต้อง");
  }
  const userId = mem.user_id as string;

  const { data: before, error: beforeErr } = await admin
    .from("profiles")
    .select("full_name, email")
    .eq("id", userId)
    .maybeSingle();
  if (beforeErr) return fail(beforeErr.message);
  if (!before) return fail("ไม่พบข้อมูลผู้ใช้");

  // The login first: it is the step most likely to be refused (a name already
  // taken), and then nothing else has been touched.
  if (email) {
    const { data: current, error: getErr } = await admin.auth.admin.getUserById(userId);
    if (getErr) return fail(getErr.message);
    // Already the login: a retry after a later step failed. Skip the auth
    // change, but still write the profile below, or the list never catches up.
    const alreadyLogin = (current.user?.email ?? "").toLowerCase() === email;

    if (!alreadyLogin) {
      // Asked up front: GoTrue answers a taken address with a bare 500 and a
      // message of "{}", which cannot be told apart from any other failure.
      // Every account has a profile carrying its login, so that is where to look.
      const { data: taken, error: takenErr } = await admin
        .from("profiles")
        .select("id")
        // Exact, not ilike: "_" is a wildcard there, and usernames use it.
        // toAuthEmail already lowercased the new address.
        .eq("email", email)
        .neq("id", userId)
        .limit(1);
      if (takenErr) return fail(takenErr.message);
      if (taken?.length) return fail("ชื่อผู้ใช้นี้มีคนใช้อยู่แล้ว");

      // email_confirm applies the change at once. Without it GoTrue may hold the
      // new address as pending and try to mail a confirmation to it — and
      // @unicloud.local mailboxes do not exist.
      const { error: e } = await admin.auth.admin.updateUserById(userId, {
        email,
        email_confirm: true,
      });
      if (e) {
        const detail = e.message && e.message !== "{}" ? ": " + e.message : "";
        return fail("เปลี่ยนชื่อผู้ใช้ไม่สำเร็จ — ชื่อนี้อาจมีคนใช้อยู่แล้ว หรือลองใหม่อีกครั้ง" + detail);
      }
    }
  }

  // Jobs and the calendar show the roster's own copy of the name, taken when
  // the technician joined (ensureTechnician). It follows the change as long as
  // it is still that copy; one edited by hand in กองช่าง is left alone. Done
  // before the profile, whose old name is how the copy is recognised: the
  // other way round, a retry could no longer tell. The session client, so the
  // audit log says who did it.
  if (before.full_name !== fullName) {
    const copied = before.full_name || displayUsername(before.email) || "ช่าง";
    const { error: techErr } = await ctx.supabase
      .from("technicians")
      .update({ name: fullName })
      .eq("org_id", ctx.org.id)
      .eq("user_id", userId)
      .eq("name", copied);
    if (techErr)
      return fail("ปรับชื่อในทะเบียนช่างไม่สำเร็จ กดบันทึกอีกครั้ง: " + techErr.message);
  }

  // Profiles only let a user update their own row, so the session client
  // would match nothing here and say nothing. The admin client it is, and an
  // empty result counts as a failure.
  const { data: prof, error: profErr } = await admin
    .from("profiles")
    .update({ full_name: fullName, ...(email ? { email } : {}) })
    .eq("id", userId)
    .select("id");
  revalidatePath("/users");
  revalidatePath("/technicians");
  revalidatePath("/work-orders");
  if (profErr || !prof?.length)
    return fail(
      "บันทึกข้อมูลผู้ใช้ไม่ครบ กดบันทึกอีกครั้ง" + (profErr ? ": " + profErr.message : "")
    );
  return ok();
}

export async function removeMember(memberId: string): Promise<ActionResult> {
  const { ctx, error } = await requireAdmin();
  if (error) return fail(error);
  const { data: removed, error: e } = await ctx.supabase
    .from("organization_members")
    .delete()
    .eq("id", memberId)
    .eq("org_id", ctx.org.id)
    .neq("role", "owner")
    .select("id");
  if (e) return fail(e.message);
  if (!removed?.length)
    return fail("ไม่พบสมาชิก หรือเป็นเจ้าของระบบ (นำเจ้าของออกไม่ได้)");
  revalidatePath("/users");
  revalidatePath("/technicians");
  return ok();
}
