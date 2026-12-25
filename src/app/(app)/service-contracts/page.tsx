import { rows, fetchAllRes } from "@/lib/data";
import { ContractsView } from "./contracts-view";
import { requireFullAccess } from "@/lib/page-access";
import { projectEngineerIds } from "@/lib/project-engineers";

export default async function ServiceContractsPage({
  searchParams,
}: {
  searchParams: Promise<{ site?: string }>;
}) {
  const { supabase, org } = await requireFullAccess();
  // ?site=<id> — arrived from a site's own page, asking about that site only.
  const { site: scopeSiteId } = await searchParams;

  const [contractsRes, visitStatsRes, companiesRes, sitesRes, techRes] =
    await Promise.all([
    fetchAllRes(() =>
      supabase
        .from("service_contracts")
        .select("*")
        .eq("org_id", org.id)
        .order("created_at", { ascending: false })
        .order("id")
    ),
    // Aggregated per contract in SQL (view, migration 0022) instead of
    // pulling every visit row org-wide.
    fetchAllRes(() =>
      supabase
        .from("contract_visit_stats")
        .select("contract_id, total, done, next_due")
        .eq("org_id", org.id)
        .order("contract_id")
    ),
    fetchAllRes(() =>
      supabase
        .from("companies")
        .select("id, name")
        .eq("org_id", org.id)
        .order("name")
        .order("id")
    ),
    fetchAllRes(() =>
      supabase
        .from("sites")
        .select("id, name, company_id")
        .eq("org_id", org.id)
        .order("name")
        .order("id")
    ),
    supabase
      .from("technicians")
      .select("id, name")
      .eq("org_id", org.id)
      .eq("active", true)
      .order("name"),
  ]);

  const contracts = rows(contractsRes);
  const companies = rows(companiesRes);
  const sites = rows(sitesRes);
  const engineers = await projectEngineerIds(supabase, org.id);
  const technicians = rows(techRes).filter((t) => !engineers.has(t.id as string));

  const stats = new Map<
    string,
    { total: number; done: number; nextDue: string | null }
  >(
    rows(visitStatsRes).map((v) => [
      v.contract_id as string,
      { total: v.total ?? 0, done: v.done ?? 0, nextDue: v.next_due ?? null },
    ])
  );

  return (
    <ContractsView
      contracts={(contracts ?? []).map((c) => ({
        ...c,
        ...(stats.get(c.id) ?? { total: 0, done: 0, nextDue: null }),
      }))}
      companies={companies ?? []}
      sites={sites ?? []}
      technicians={technicians ?? []}
      scopeSite={(sites ?? []).find((s) => s.id === scopeSiteId) ?? null}
    />
  );
}
