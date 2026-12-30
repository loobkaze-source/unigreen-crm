"use server";

import { revalidatePath } from "next/cache";
import { getSessionContext } from "@/lib/data";
import { type ActionResult, ok, fail } from "@/lib/action-result";
import {
  NEXT_STATUS,
  addresses,
  isAddress,
  type ApprovalKind,
  type ApprovalStatus,
} from "@/lib/erom-approval";
import { quoteTotals, SHELL_TAX_ID, type QuoteLine } from "@/lib/quotation";
import { canQuote } from "@/lib/roles";

const NO_PERMISSION =
  "เฉพาะ Customer Service / Dispatcher / Accounting (หรือแอดมิน) เท่านั้นที่ขออนุมัติ EROM ได้";
const PATH = "/cases/erom-approval";

const text = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

/** The session, or null for someone who may not do any of this. */
async function allowed() {
  const ctx = await getSessionContext();
  return canQuote(ctx.isAdmin, ctx.appRoles) ? ctx : null;
}

export type ApprovalInput = {
  eromId: string;
  kind: ApprovalKind;
  batchName: string;
  subject: string;
  cc: string;
  items: { quotationId: string; description: string; reason: string }[];
};

/** Puts the email together and keeps it as ยังไม่ส่ง. The figures and the job
 *  numbers are read from the quotations here, never taken from the browser. */
export async function createApproval(input: ApprovalInput): Promise<ActionResult> {
  const ctx = await allowed();
  if (!ctx) return fail(NO_PERMISSION);
  const { supabase, org } = ctx;

  const batch_name = text(input.batchName, 120);
  const subject = text(input.subject, 300);
  if (!batch_name || !subject) return fail("กรุณากรอกชื่อชุดและหัวข้ออีเมล");
  if (input.kind !== "WF" && input.kind !== "WA") return fail("กรุณาเลือกประเภทงาน WF หรือ WA");
  const cc = addresses(text(input.cc, 1000));
  const bad = cc.find((a) => !isAddress(a));
  if (bad) return fail(`อีเมล CC ไม่ถูกต้อง: ${bad}`);
  const asked = Array.isArray(input.items) ? input.items : [];
  if (!asked.length) return fail("เลือกอย่างน้อย 1 งาน");
  if (asked.length > 100) return fail("เลือกได้ไม่เกิน 100 งานต่อชุด");
  const ids = asked.map((i) => i.quotationId);
  if (new Set(ids).size !== ids.length) return fail("มีใบเสนอราคาซ้ำในชุด");

  const [eromRes, quoteRes] = await Promise.all([
    supabase.from("erom_contacts").select("id").eq("org_id", org.id).eq("id", input.eromId).maybeSingle(),
    supabase
      .from("quotations")
      .select(
        "id, quote_no, location_code, wo_no, station_name, lines, discount_pct, vat_pct, cases!inner(status, companies!inner(tax_id))"
      )
      .eq("org_id", org.id)
      .eq("cases.companies.tax_id", SHELL_TAX_ID)
      .eq("cases.status", "quoting")
      .in("id", ids),
  ]);
  if (eromRes.error) return fail(eromRes.error.message);
  if (quoteRes.error) return fail(quoteRes.error.message);
  if (!eromRes.data) return fail("กรุณาเลือก EROM");
  const quotes = new Map((quoteRes.data ?? []).map((q) => [q.id as string, q]));

  const items = [];
  for (const [position, i] of asked.entries()) {
    const q = quotes.get(i.quotationId);
    if (!q) return fail("บางใบไม่อยู่ในสถานะทำใบเสนอราคาแล้ว — ลองโหลดหน้าใหม่");
    const reason = text(i.reason, 500);
    if (!reason) return fail(`${q.quote_no}: กรุณาระบุสาเหตุที่ไม่ใช่งานประกัน`);
    if (!q.wo_no) return fail(`${q.quote_no}: ใบเสนอราคายังไม่มีเลข WO`);
    items.push({
      org_id: org.id,
      quotation_id: i.quotationId,
      position,
      gsd_id: (q.location_code as string | null) ?? "",
      wo_no: q.wo_no as string,
      station_name: (q.station_name as string | null) ?? "",
      description: text(i.description, 1000),
      amount: quoteTotals(q.lines as QuoteLine[], Number(q.discount_pct), Number(q.vat_pct)).net,
      reason,
    });
  }

  const { data, error } = await supabase
    .from("erom_approvals")
    .insert({ org_id: org.id, erom_id: input.eromId, kind: input.kind, batch_name, subject, cc: cc.join(", ") })
    .select("id")
    .single();
  if (error) return fail(error.code === "23505" ? `ชื่อชุด ${batch_name} ถูกใช้ไปแล้ว` : error.message);

  const { error: itemError } = await supabase
    .from("erom_approval_items")
    .insert(items.map((i) => ({ ...i, approval_id: data.id })));
  if (itemError) {
    // An email with no rows in it is not one: take it back out.
    const { error: undo } = await supabase.from("erom_approvals").delete().eq("id", data.id).eq("org_id", org.id);
    const why =
      itemError.code === "23505" ? "มีใบเสนอราคาที่อยู่ในชุดอื่นแล้ว — ลองโหลดหน้าใหม่" : itemError.message;
    return fail(undo ? `${why} (และลบชุดที่สร้างค้างไว้ไม่สำเร็จ: ${undo.message})` : why);
  }
  revalidatePath(PATH);
  return ok(data.id as string);
}

/** Moves an email along, from the status the person was looking at: two people
 *  pressing at once must not undo each other. The database moves the cases with
 *  it: sent puts them at ขออนุมัติใบเสนอราคา, undone or refused puts them back
 *  (migration 0093). */
export async function setApprovalStatus(
  id: string,
  from: ApprovalStatus,
  to: ApprovalStatus
): Promise<ActionResult> {
  const ctx = await allowed();
  if (!ctx) return fail(NO_PERMISSION);
  if (!NEXT_STATUS[from]?.includes(to)) return fail("เปลี่ยนสถานะแบบนี้ไม่ได้");
  const now = new Date().toISOString();
  const stamps =
    to === "draft"
      ? { sent_at: null, decided_at: null }
      : to === "sent"
        ? { ...(from === "draft" ? { sent_at: now } : null), decided_at: null }
        : { decided_at: now };
  const { data, error } = await ctx.supabase
    .from("erom_approvals")
    .update({ status: to, ...stamps })
    .eq("id", id)
    .eq("org_id", ctx.org.id)
    .eq("status", from)
    .select("id");
  if (error) return fail(error.message);
  if (!data?.length) return fail("สถานะถูกเปลี่ยนไปแล้ว — ลองโหลดหน้าใหม่");
  revalidatePath("/cases", "layout");
  return ok();
}

/** Takes out an email not sent, or turned down, so its jobs can be asked again. */
export async function deleteApproval(id: string): Promise<ActionResult> {
  const ctx = await allowed();
  if (!ctx) return fail(NO_PERMISSION);
  const { data, error } = await ctx.supabase
    .from("erom_approvals")
    .delete()
    .eq("id", id)
    .eq("org_id", ctx.org.id)
    .in("status", ["draft", "rejected"])
    .select("id");
  if (error) return fail(error.message);
  if (!data?.length) return fail("ลบได้เฉพาะชุดที่ยังไม่ส่งหรือไม่อนุมัติ");
  revalidatePath(PATH);
  return ok();
}

export async function saveEromEmail(id: string, value: string): Promise<ActionResult> {
  const ctx = await allowed();
  if (!ctx) return fail(NO_PERMISSION);
  const email = text(value, 200);
  if (email && !isAddress(email)) return fail("รูปแบบอีเมลไม่ถูกต้อง");
  const { data, error } = await ctx.supabase
    .from("erom_contacts")
    .update({ email: email || null })
    .eq("id", id)
    .eq("org_id", ctx.org.id)
    .select("id");
  if (error) return fail(error.message);
  if (!data?.length) return fail("ไม่พบ EROM คนนี้");
  revalidatePath(PATH);
  return ok();
}
