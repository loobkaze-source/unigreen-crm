import type { SessionContext } from "@/lib/data";
import { rows } from "@/lib/data";
import type { CaseOption } from "./work-order-modal";
import { isWoType } from "./constants";
import { SLA_JOB_COLUMNS, slaStop, type SlaJob } from "@/lib/sla";
import type { SlaPriority } from "@/lib/database.types";

/** Newest cases offered in the picker. Older ones are reachable from the case. */
const CASE_LIMIT = 500;

/**
 * The cases a work order can be raised against, each carrying what the form
 * fills in when one is picked: who reported it, from where, and which machines
 * are affected. Loaded here rather than in each page so the list and the detail
 * view offer the same thing.
 */
export async function loadCaseOptions(
  supabase: SessionContext["supabase"],
  orgId: string
): Promise<CaseOption[]> {
  // The linked assets ride along embedded — one round trip, and no giant
  // .in(...500 ids) URL for the junction table.
  const casesRes = await supabase
    .from("cases")
    .select(
      `id, code, number, subject, note, case_type, company_id, site_id, contact_id, case_assets(equipment_id), sla_priority, sla_due_at, work_orders(${SLA_JOB_COLUMNS})`
    )
    .eq("org_id", orgId)
    .order("number", { ascending: false })
    .limit(CASE_LIMIT);
  const cases = rows(casesRes);
  if (!cases.length) return [];

  const assetIds: Record<string, string[]> = {};
  for (const c of cases) {
    const links = (c as { case_assets?: { equipment_id: string }[] }).case_assets;
    if (links?.length) assetIds[c.id as string] = links.map((l) => l.equipment_id);
  }

  return cases.map((c) => ({
    id: c.id as string,
    // The code is what anyone quotes; the old running number is the fallback
    // for cases opened before there was one.
    name: `${c.code ?? (c.number ? `CASE-${String(c.number).padStart(4, "0")}` : "เคส")} · ${c.subject}`,
    company_id: (c.company_id as string) ?? null,
    site_id: (c.site_id as string) ?? null,
    contact_id: (c.contact_id as string) ?? null,
    subject: (c.subject as string) ?? "",
    note: (c.note as string) ?? "",
    asset_ids: assetIds[c.id as string] ?? [],
    // Older cases hold Venio workflow codes here (WF_UNW, Warranty), which are
    // not job types; only a listed type is carried into the job.
    type: isWoType(c.case_type as string | null) ? (c.case_type as string) : null,
    sla_priority: (c.sla_priority as SlaPriority | null) ?? null,
    sla_due_at: (c.sla_due_at as string | null) ?? null,
    sla_stopped_at: slaStop(
      (c.sla_priority as SlaPriority | null) ?? null,
      (c as { work_orders?: SlaJob[] | null }).work_orders ?? null
    ),
  }));
}
