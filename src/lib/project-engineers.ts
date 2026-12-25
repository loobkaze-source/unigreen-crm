import type { SessionContext } from "@/lib/data";
import { hasRole, PROJECT_ENGINEER } from "@/lib/roles";

/**
 * The people on the technician roster who are there as Project Engineer only:
 * taken for a project site like any technician, never sent on a service job.
 * Someone who is a Technician as well is a technician here.
 *
 * Read from the members' roles, which is where the difference lives; the
 * roster row itself is the same.
 */
export async function projectEngineerIds(
  supabase: SessionContext["supabase"],
  orgId: string
): Promise<Set<string>> {
  const { data: members, error } = await supabase
    .from("organization_members")
    .select("user_id, app_roles")
    .eq("org_id", orgId)
    .contains("app_roles", [PROJECT_ENGINEER]);
  if (error) throw new Error(error.message);
  const users = (members ?? [])
    .filter((m) => !hasRole(m.app_roles as string[] | null, "Technician"))
    .map((m) => m.user_id as string);
  if (!users.length) return new Set();
  const { data, error: tErr } = await supabase
    .from("technicians")
    .select("id")
    .eq("org_id", orgId)
    .in("user_id", users);
  if (tErr) throw new Error(tErr.message);
  return new Set((data ?? []).map((t) => t.id as string));
}
