import type { SessionContext } from "@/lib/data";
import { SHELL_TAX_ID } from "@/lib/quotation";

/**
 * Whether a case still has to be quoted before it can go to วางบิล. Only a
 * Shell case does: other customers can be quoted here too, but many are quoted
 * in TRCloud, and their cases must not wait for a copy.
 *
 * `companyId` is the customer the case is being saved with, when that may
 * differ from the stored one. `caseId` is null for a case not created yet.
 * A failed read is an error, never "no quotation needed".
 */
export async function needsQuotation(
  supabase: SessionContext["supabase"],
  orgId: string,
  caseId: string | null,
  companyId?: string | null
): Promise<{ needed: boolean } | { error: string }> {
  let customer = companyId;
  if (customer === undefined && caseId) {
    const { data, error } = await supabase
      .from("cases")
      .select("company_id")
      .eq("id", caseId)
      .eq("org_id", orgId)
      .maybeSingle();
    if (error) return { error: error.message };
    customer = data?.company_id as string | null | undefined;
  }
  if (!customer) return { needed: false };

  const { data: company, error: cErr } = await supabase
    .from("companies")
    .select("tax_id")
    .eq("id", customer)
    .eq("org_id", orgId)
    .maybeSingle();
  if (cErr) return { error: cErr.message };
  if (company?.tax_id !== SHELL_TAX_ID) return { needed: false };
  if (!caseId) return { needed: true };

  const { count, error } = await supabase
    .from("quotations")
    .select("id", { count: "exact", head: true })
    .eq("org_id", orgId)
    .eq("case_id", caseId);
  if (error) return { error: error.message };
  return { needed: !count };
}
