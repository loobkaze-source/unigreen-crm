"use server";

import { revalidatePath } from "next/cache";
import { getSessionContext } from "@/lib/data";
import { type ActionResult, ok, fail } from "@/lib/action-result";
import { canQuote } from "@/lib/roles";
import { SHELL_TAX_ID, type QuoteFields } from "@/lib/quotation";

const NO_PERMISSION =
  "เฉพาะ Customer Service / Dispatcher / Accounting (หรือแอดมิน) เท่านั้นที่ทำใบเสนอราคาได้";

const text = (v: unknown) => (typeof v === "string" ? v.trim() : "") || null;
/** Two decimals at most, which is what the arithmetic and the paper keep. */
const num = (v: unknown, max: number) => {
  const n = typeof v === "number" ? v : NaN;
  return Number.isFinite(n) && n >= 0 && n <= max ? Math.round(n * 100) / 100 : null;
};

export async function saveQuotation(
  caseId: string,
  id: string | null,
  input: QuoteFields
): Promise<ActionResult> {
  const { supabase, org, isAdmin, appRoles } = await getSessionContext();
  if (!canQuote(isAdmin, appRoles)) return fail(NO_PERMISSION);

  const quote_no = text(input.quote_no);
  if (!quote_no || quote_no.endsWith("-")) return fail("กรุณากรอกเลขที่ใบเสนอราคาให้ครบ");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.issue_date ?? "")) return fail("กรุณาเลือกวันที่ออกเอกสาร");
  const customer_name = text(input.customer_name);
  if (!customer_name) return fail("กรุณากรอกชื่อลูกค้า");
  const discount_pct = num(input.discount_pct, 100);
  const vat_pct = num(input.vat_pct, 100);
  if (discount_pct == null || vat_pct == null) return fail("ส่วนลดและ VAT ต้องอยู่ระหว่าง 0–100");

  if (!Array.isArray(input.lines) || !input.lines.length) return fail("กรุณาเพิ่มรายการอย่างน้อย 1 รายการ");
  if (input.lines.length > 100) return fail("รายการมากเกินไป (ไม่เกิน 100)");
  const lines = [];
  for (const [i, l] of input.lines.entries()) {
    const name = text(l.name);
    const qty = num(l.qty, 1_000_000);
    const unit_price = num(l.unit_price, 100_000_000);
    if (!name) return fail(`รายการที่ ${i + 1}: กรุณากรอกรายละเอียด`);
    if (!qty) return fail(`รายการที่ ${i + 1}: จำนวนต้องมากกว่า 0`);
    if (unit_price == null) return fail(`รายการที่ ${i + 1}: กรุณากรอกราคาต่อหน่วย`);
    lines.push({
      product_id: text(l.product_id),
      code: text(l.code) ?? "",
      name,
      note: text(l.note) ?? "",
      qty,
      unit: text(l.unit) ?? "",
      unit_price,
    });
  }

  const { data: c, error: caseError } = await supabase
    .from("cases")
    .select("id, companies(tax_id)")
    .eq("id", caseId)
    .eq("org_id", org.id)
    .maybeSingle();
  if (caseError) return fail(caseError.message);
  if (!c) return fail("ไม่พบเคสนี้ในองค์กรของคุณ");
  // The embed is to-one, whatever the inferred type says.
  if ((c.companies as unknown as { tax_id: string | null } | null)?.tax_id !== SHELL_TAX_ID)
    return fail("ใบเสนอราคาแบบนี้ใช้ได้เฉพาะเคสของ Shell");

  const prepared_by_id = text(input.prepared_by_id);
  const approved_by_id = text(input.approved_by_id);
  const signerIds = [...new Set([prepared_by_id, approved_by_id].filter((v) => v !== null))];
  if (signerIds.length) {
    // Only people of the caller's own organization can be read here.
    const { data: signers, error: signerError } = await supabase
      .from("profiles")
      .select("id")
      .in("id", signerIds)
      .not("signature_path", "is", null);
    if (signerError) return fail(signerError.message);
    if (signers.length !== signerIds.length) return fail("ผู้ลงนามที่เลือกยังไม่มีลายเซ็นในระบบ");
  }

  const payload = {
    quote_no,
    issue_date: input.issue_date,
    customer_name,
    attention: text(input.attention),
    tel: text(input.tel),
    mobile: text(input.mobile),
    address: text(input.address),
    subject: text(input.subject),
    station_name: text(input.station_name),
    location_code: text(input.location_code),
    wo_ref: text(input.wo_ref),
    wo_no: text(input.wo_no),
    description: text(input.description),
    lines,
    discount_pct,
    vat_pct,
    delivery: text(input.delivery),
    payment: text(input.payment),
    valid_until: text(input.valid_until),
    sale_contact: text(input.sale_contact),
    sale_phone: text(input.sale_phone),
    sale_email: text(input.sale_email),
    prepared_by: text(input.prepared_by),
    prepared_title: text(input.prepared_title),
    prepared_by_id,
    approved_by: text(input.approved_by),
    approved_title: text(input.approved_title),
    approved_by_id,
  };

  const { data, error } = id
    ? await supabase
        .from("quotations")
        .update(payload)
        .eq("id", id)
        .eq("case_id", caseId)
        .eq("org_id", org.id)
        .select("id")
        .maybeSingle()
    : await supabase
        .from("quotations")
        .insert({ ...payload, org_id: org.id, case_id: caseId })
        .select("id")
        .single();
  if (error)
    return fail(error.code === "23505" ? `เลขที่ ${quote_no} ถูกใช้ไปแล้ว` : error.message);
  if (!data) return fail("ไม่พบใบเสนอราคานี้ — อาจถูกลบไปแล้ว");

  revalidatePath(`/cases/${caseId}`, "layout");
  return ok(data.id as string);
}

export async function deleteQuotation(caseId: string, id: string): Promise<ActionResult> {
  const { supabase, org, isAdmin, appRoles } = await getSessionContext();
  if (!canQuote(isAdmin, appRoles)) return fail(NO_PERMISSION);
  const { data, error } = await supabase
    .from("quotations")
    .delete()
    .eq("id", id)
    .eq("case_id", caseId)
    .eq("org_id", org.id)
    .select("id");
  if (error) return fail(error.message);
  if (!data?.length) return fail("ไม่พบใบเสนอราคานี้ — อาจถูกลบไปแล้ว");
  revalidatePath(`/cases/${caseId}`, "layout");
  return ok();
}
