import type { getSessionContext } from "@/lib/data";
import { displayUsername, USERNAME_DOMAIN } from "@/lib/username";

type Supabase = Awaited<ReturnType<typeof getSessionContext>>["supabase"];

/** A login like `name@unicloud.local` is a username, not somewhere to write to. */
const realEmail = (email: string | null | undefined) =>
  email && !email.toLowerCase().endsWith(`@${USERNAME_DOMAIN}`) ? email : null;

/**
 * Gives every user holding the Technician role a place on the roster
 * (กองช่าง), if they do not have one yet. Idempotent, and safe to run from two
 * page loads at once: the insert ignores a user who already has a row.
 *
 * Run by the กองช่าง page every time it is opened, so the roster never waits
 * for someone to remember a button. The user forms add technicians too, but
 * they are not the only way a role arrives — an invite carries its roles into
 * the account on signup, and roles have been set by script — and this catches
 * all of them.
 *
 * It only adds. Someone whose Technician role is taken away keeps their row,
 * because the row is what their past jobs point at; switching them off is the
 * roster's own "พักงาน".
 *
 * Returns how many were added, or the error that stopped it.
 */
export async function syncTechnicianUsers(
  supabase: Supabase,
  orgId: string
): Promise<{ added: number; error: string | null }> {
  const [membersRes, existingRes] = await Promise.all([
    supabase
      .from("organization_members")
      .select("user_id")
      .eq("org_id", orgId)
      .contains("app_roles", ["Technician"]),
    supabase.from("technicians").select("user_id").eq("org_id", orgId).not("user_id", "is", null),
  ]);
  if (membersRes.error) return { added: 0, error: membersRes.error.message };
  if (existingRes.error) return { added: 0, error: existingRes.error.message };

  const linked = new Set((existingRes.data ?? []).map((t) => t.user_id as string));
  const toAdd = [
    ...new Set((membersRes.data ?? []).map((m) => m.user_id as string).filter(Boolean)),
  ].filter((id) => !linked.has(id));
  if (!toAdd.length) return { added: 0, error: null };

  const { data: profiles, error: pErr } = await supabase
    .from("profiles")
    .select("id, full_name, email")
    .in("id", toAdd);
  if (pErr) return { added: 0, error: pErr.message };
  const byId = new Map((profiles ?? []).map((p) => [p.id as string, p]));

  const { error } = await supabase.from("technicians").upsert(
    toAdd.map((uid) => {
      const p = byId.get(uid);
      return {
        org_id: orgId,
        user_id: uid,
        name: p?.full_name || displayUsername(p?.email) || "ช่าง",
        email: realEmail(p?.email),
        skills: [] as string[],
        certifications: [] as string[],
        active: true,
      };
    }),
    { onConflict: "org_id,user_id", ignoreDuplicates: true }
  );
  if (error) return { added: 0, error: error.message };
  return { added: toAdd.length, error: null };
}
