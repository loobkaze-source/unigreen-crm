import { rows } from "@/lib/data";
import { TechniciansView } from "./technicians-view";
import { requireFullAccess } from "@/lib/page-access";
import { projectEngineerIds } from "@/lib/project-engineers";
import { syncTechnicianUsers, colorUncoloredTechnicians } from "@/lib/technician-sync";

export default async function TechniciansPage() {
  const { supabase, org, isAdmin } = await requireFullAccess();

  // Technician users join the roster by opening this page — no button to
  // remember. Done before the read below so they are on it the first time.
  // A failure here is not worth losing the page over: the roster still shows,
  // and the next visit tries again.
  const sync = await syncTechnicianUsers(supabase, org.id);
  if (sync.error) console.error("[technicians] sync from users failed:", sync.error);
  // Then everyone without a colour — the ones just added included — gets one.
  const colored = await colorUncoloredTechnicians(supabase, org.id);
  if (colored.error) console.error("[technicians] giving colours failed:", colored.error);

  const [techRes, teamsRes, membersRes, engineers] = await Promise.all([
    supabase
      .from("technicians")
      .select("*")
      .eq("org_id", org.id)
      .order("created_at", { ascending: false })
      .limit(1000),
    supabase
      .from("technician_teams")
      .select("*")
      .eq("org_id", org.id)
      .order("position", { ascending: true })
      .order("name", { ascending: true }),
    supabase.from("technician_team_members").select("team_id, technician_id").eq("org_id", org.id),
    projectEngineerIds(supabase, org.id),
  ]);

  return (
    <TechniciansView
      technicians={rows(techRes)}
      teams={rows(teamsRes)}
      teamMembers={rows(membersRes)}
      projectEngineers={[...engineers]}
      isAdmin={isAdmin}
    />
  );
}
