import type { getSessionContext } from "@/lib/data";
import { displayUsername, USERNAME_DOMAIN } from "@/lib/username";
import { ROSTER_ROLES } from "@/lib/roles";
import { randomTechColors } from "@/lib/technician-colors";

type Supabase = Awaited<ReturnType<typeof getSessionContext>>["supabase"];

/** A login like `name@unicloud.local` is a username, not somewhere to write to. */
const realEmail = (email: string | null | undefined) =>
  email && !email.toLowerCase().endsWith(`@${USERNAME_DOMAIN}`) ? email : null;

/**
 * Gives every user holding a roster role (Technician, Project Engineer) a place on the roster
 * (กองช่าง), if they do not have one yet. Idempotent, and safe to run from two
 * page loads at once: the insert ignores a user who already has a row.
 *
 * Run by the กองช่าง page every time it is opened, so the roster never waits
 * for someone to remember a button. The user forms add technicians too, but
 * they are not the only way a role arrives — an invite carries its roles into
 * the account on signup, and roles have been set by script — and this catches
 * all of them.
 *
 * Someone whose roster role is taken away keeps their row, because the
 * row is what their past jobs point at, but is put on พักงาน. The users page
 * does that when it removes the role; this catches every other way a role
 * goes (a script, a removed member). Rows with no account (user_id null) are
 * left alone.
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
      .overlaps("app_roles", [...ROSTER_ROLES]),
    supabase
      .from("technicians")
      .select("id, user_id, active")
      .eq("org_id", orgId)
      .not("user_id", "is", null),
  ]);
  if (membersRes.error) return { added: 0, error: membersRes.error.message };
  if (existingRes.error) return { added: 0, error: existingRes.error.message };

  const holders = new Set(
    (membersRes.data ?? []).map((m) => m.user_id as string).filter(Boolean)
  );
  const lapsed = (existingRes.data ?? [])
    .filter((t) => t.active && !holders.has(t.user_id as string))
    .map((t) => t.id as string);
  if (lapsed.length) {
    const { error } = await supabase
      .from("technicians")
      .update({ active: false })
      .eq("org_id", orgId)
      .in("id", lapsed);
    if (error) return { added: 0, error: error.message };
  }

  const linked = new Set((existingRes.data ?? []).map((t) => t.user_id as string));
  const toAdd = [...holders].filter((id) => !linked.has(id));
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

/**
 * Gives every technician who has no colour yet a random one, kept apart from
 * the colours already in use (randomTechColors). Run by the กองช่าง page after
 * syncTechnicianUsers, so someone new arrives with a colour of their own.
 *
 * Only fills blanks: each write is guarded by `color is null`, so a colour
 * someone picked by hand — even in the moment between this read and write —
 * is never replaced.
 */
export async function colorUncoloredTechnicians(
  supabase: Supabase,
  orgId: string
): Promise<{ colored: number; error: string | null }> {
  const { data, error } = await supabase
    .from("technicians")
    .select("id, color")
    .eq("org_id", orgId)
    .order("created_at", { ascending: true });
  if (error) return { colored: 0, error: error.message };
  const all = data ?? [];
  const blank = all.filter((t) => !t.color);
  if (!blank.length) return { colored: 0, error: null };

  const colors = randomTechColors(
    blank.length,
    all.map((t) => t.color as string | null)
  );
  const results = await Promise.all(
    blank.map((t, i) =>
      supabase
        .from("technicians")
        .update({ color: colors[i] })
        .eq("id", t.id)
        .eq("org_id", orgId)
        .is("color", null)
    )
  );
  const failed = results.find((r) => r.error);
  if (failed?.error) return { colored: 0, error: failed.error.message };
  return { colored: blank.length, error: null };
}
