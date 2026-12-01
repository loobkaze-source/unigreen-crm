import { rows } from "@/lib/data";
import { TechniciansView } from "./technicians-view";
import { requireFullAccess } from "@/lib/page-access";

export default async function TechniciansPage() {
  const { supabase, org } = await requireFullAccess();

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
