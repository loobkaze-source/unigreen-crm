import { rows } from "@/lib/data";
import { TechniciansView } from "./technicians-view";
import { requireFullAccess } from "@/lib/page-access";
import { syncTechnicianUsers } from "@/lib/technician-sync";

export default async function TechniciansPage() {
  const { supabase, org } = await requireFullAccess();

  // Technician users join the roster by opening this page — no button to
  // remember. Done before the read below so they are on it the first time.
  // A failure here is not worth losing the page over: the roster still shows,
  // and the next visit tries again.
  const sync = await syncTechnicianUsers(supabase, org.id);
  if (sync.error) console.error("[technicians] sync from users failed:", sync.error);

  const [techRes, teamsRes] = await Promise.all([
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
  ]);

  return <TechniciansView technicians={rows(techRes)} teams={rows(teamsRes)} />;
}
