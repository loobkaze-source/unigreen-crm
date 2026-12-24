"use server";

import { revalidatePath } from "next/cache";
import { getSessionContext } from "@/lib/data";
import { type ActionResult, ok, fail } from "@/lib/action-result";

export type CompanyInput = {
  id?: string;
  customer_code?: string;
  tax_id?: string;
  tags?: string[];
  name: string;
  industry?: string;
  website?: string;
  phone?: string;
  address?: string;
  notes?: string;
};

export async function saveCompany(input: CompanyInput): Promise<ActionResult> {
  const { supabase, org } = await getSessionContext();
  const name = input.name?.trim();
  if (!name) return fail("กรุณากรอกชื่อบริษัท");

  const tags = [
    ...new Set((input.tags ?? []).map((t) => t.trim()).filter(Boolean)),
  ];
  const payload = {
    org_id: org.id,
    customer_code: input.customer_code?.trim() || null,
    tax_id: input.tax_id?.trim() || null,
    tags,
    name,
    industry: input.industry?.trim() || null,
    website: input.website?.trim() || null,
    phone: input.phone?.trim() || null,
    address: input.address?.trim() || null,
    notes: input.notes?.trim() || null,
  };

  if (input.id) {
    const { data: updated, error } = await supabase
      .from("companies")
      .update(payload)
      .eq("id", input.id)
      .eq("org_id", org.id)
      .select("id");
    if (error) return fail(error.message);
    if (!updated?.length) return fail("ไม่พบบริษัทนี้ในองค์กรของคุณ");
  } else {
    const { data, error } = await supabase.from("companies").insert(payload).select("id").single();
    if (error) return fail(error.message);
    revalidatePath("/companies");
    return ok(data.id);
  }

  revalidatePath("/companies");
  return ok();
}

export async function deleteCompany(id: string): Promise<ActionResult> {
  const { supabase, org } = await getSessionContext();
  const { error } = await supabase
    .from("companies")
    .delete()
    .eq("id", id)
    .eq("org_id", org.id);
  if (error) return fail(error.message);
  revalidatePath("/companies");
  return ok();
}
