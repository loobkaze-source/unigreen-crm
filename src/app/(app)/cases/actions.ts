"use server";

import { revalidatePath } from "next/cache";
import { CASE_DEPTS, DEFAULT_CASE_DEPT, type CaseDept } from "./constants";
import { getSessionContext, fetchAll, type SessionContext } from "@/lib/data";
import { type ActionResult, ok, fail } from "@/lib/action-result";
import { CASE_ROLES, canSettleCases, hasRole } from "@/lib/roles";
import { canMoveCase, isCaseClosed } from "@/lib/case-status";
import { needsQuotation } from "@/lib/case-billing";
import { notifyBilling } from "@/lib/push";
import { isOwnStoragePath } from "@/lib/storage-path";
import { bangkokInputToIso } from "@/lib/format";
import { isSlaPriority, proposedDue } from "@/lib/sla";
import type { CaseStatus } from "@/lib/database.types";

export type CaseInput = {
  id?: string;
  subject: string;
  status: CaseStatus;
  case_type?: string;
  case_from?: string;
  /** Only read when creating: the code is fixed once the case has one. */
  dept_code?: string;
  customer_wo_ref?: string;
  note?: string;
  action?: string;
  employee?: string;
  team?: string;
  company_id?: string | null;
  contact_id?: string | null;
  site_id?: string | null;
  supporter_id?: string | null;
  /** Assets affected by this case, each with a reported condition. The first
   *  one is mirrored into cases.equipment_id for backward compatibility. */
  assets?: { equipment_id: string; condition?: AssetCondition | null }[];
  case_date?: string | null;
  /** Shell's P1–P5 or the EV station CAT1–3; empty means no SLA. */
  sla_priority?: string | null;
  /** Bangkok wall clock from the picker. Empty: proposed from the priority. */
  sla_due_at?: string | null;
};

type AssetCondition = "operational" | "degraded" | "down";

/** Opening/managing cases is limited to Customer Service and Dispatcher
 *  (admin can always do everything). */
function canManageCases(ctx: Pick<SessionContext, "isAdmin" | "appRoles">) {
  return ctx.isAdmin || hasRole(ctx.appRoles, ...CASE_ROLES);
}
const NO_PERMISSION = "เฉพาะ Customer Service / Dispatcher (หรือแอดมิน) เท่านั้นที่จัดการเคสได้";

/**
 * Count work orders on a case that aren't finished (completed/cancelled).
 * A failed query must fail the close, not report zero — this guard exists
 * to stop a case closing over unfinished jobs.
 */
async function openWorkOrders(
  supabase: Awaited<ReturnType<typeof getSessionContext>>["supabase"],
  orgId: string,
  caseId: string
): Promise<{ open: number } | { error: string }> {
  const { count, error } = await supabase
    .from("work_orders")
    .select("id", { count: "exact", head: true })
    .eq("org_id", orgId)
    .eq("case_id", caseId)
    .not("status", "in", "(completed,cancelled)");
  if (error) return { error: error.message };
  return { open: count ?? 0 };
}

const CLOSE_BLOCKED = (n: number) =>
  `ปิดเคสไม่ได้ — ยังมีใบสั่งงานที่ทำไม่เสร็จ ${n} รายการ (ต้องปิดงานให้เสร็จก่อน)`;

const QUOTE_FIRST =
  "ยังวางบิลไม่ได้ — ต้องทำใบเสนอราคาของเคสนี้ก่อน (สร้างได้ที่การ์ดใบเสนอราคาในหน้าเคส)";
const QUOTE_CHECK_FAILED = "ตรวจสอบใบเสนอราคาของเคสไม่สำเร็จ: ";

/**
 * The status a case actually gets when `asked` is picked, or why it can't.
 *
 * Closing a case with a job marked มีค่าซ่อม sends it to วางบิล instead, for
 * Accounting to collect, or to ทำใบเสนอราคา when it needs a quotation and has
 * none. Nothing gets to วางบิล from work without that quotation. Only the act
 * of closing does this: a case that was already ปิดแล้ว stays there when its note
 * is edited. Cancelled jobs charge nothing.
 * `caseId` is null for a case not created yet; `companyId` is the customer the
 * case is being saved with, left out when only its status changes.
 */
async function nextStatus(
  ctx: SessionContext,
  caseId: string | null,
  asked: CaseStatus,
  companyId?: string | null
): Promise<{ status: CaseStatus; was: CaseStatus } | { error: string }> {
  const { supabase, org } = ctx;
  let was: CaseStatus = "open";
  if (caseId) {
    const { data, error } = await supabase
      .from("cases")
      .select("status")
      .eq("id", caseId)
      .eq("org_id", org.id)
      .maybeSingle();
    if (error) return { error: error.message };
    if (!data) return { error: "ไม่พบเคสนี้ในองค์กรของคุณ" };
    was = data.status as CaseStatus;
  }
  const rights = {
    canManage: canManageCases(ctx),
    canSettle: canSettleCases(ctx.isAdmin, ctx.appRoles),
  };
  if (!canMoveCase(was, asked, rights)) {
    if (asked === "settled" && was !== "billing")
      return { error: "เปลี่ยนเป็นชำระแล้วได้เฉพาะเคสที่อยู่ในสถานะวางบิล" };
    if (was === "settled" && rights.canSettle)
      return { error: "เคสนี้ชำระแล้ว — ต้องเปลี่ยนกลับเป็นวางบิลก่อน" };
    if (asked === "settled" || was === "settled")
      return { error: "เฉพาะฝ่ายบัญชี (หรือแอดมิน) เท่านั้นที่เปลี่ยนสถานะชำระแล้วได้" };
    return { error: NO_PERMISSION };
  }
  if (entersBilling({ status: asked, was })) {
    const quote = await needsQuotation(supabase, org.id, caseId, companyId);
    if ("error" in quote) return { error: QUOTE_CHECK_FAILED + quote.error };
    if (quote.needed) return { error: QUOTE_FIRST };
  }
  if (!caseId || !isCaseClosed(asked)) return { status: asked, was };
  // Already closed: the rest is about the money, which a follow-up job raised
  // since must not hold up.
  if (isCaseClosed(was) && asked !== "closed") return { status: asked, was };

  const res = await openWorkOrders(supabase, org.id, caseId);
  if ("error" in res) return { error: "ตรวจสอบใบสั่งงานของเคสไม่สำเร็จ: " + res.error };
  if (res.open > 0) return { error: CLOSE_BLOCKED(res.open) };

  if (asked === "closed" && was !== "closed") {
    const { count, error } = await supabase
      .from("work_orders")
      .select("id", { count: "exact", head: true })
      .eq("org_id", org.id)
      .eq("case_id", caseId)
      .eq("billing", "paid")
      .neq("status", "cancelled");
    if (error) return { error: "ตรวจสอบค่าซ่อมของเคสไม่สำเร็จ: " + error.message };
    if (count) {
      if (was === "quoting" || was === "quote_approval")
        return {
          error:
            "เคสนี้มีใบงานที่ระบุว่ามีค่าซ่อม จึงต้องทำใบเสนอราคาแล้วเปลี่ยนเป็นวางบิล — ถ้าไม่มีค่าซ่อม ให้แก้ที่ใบงานก่อน",
        };
      if (was === "billing")
        return {
          error:
            "เคสนี้มีใบงานที่ระบุว่ามีค่าซ่อม จึงต้องรอฝ่ายบัญชีเปลี่ยนเป็นชำระแล้ว — ถ้าไม่มีค่าซ่อม ให้แก้ที่ใบงานก่อน",
        };
      const quote = await needsQuotation(supabase, org.id, caseId, companyId);
      if ("error" in quote) return { error: QUOTE_CHECK_FAILED + quote.error };
      return { status: quote.needed ? "quoting" : "billing", was };
    }
  }
  return { status: asked, was };
}

/**
 * The case has just come to วางบิล from work. Not when Accounting takes a
 * payment back (ชำระแล้ว → วางบิล), which is their own correction.
 */
const entersBilling = (next: { status: CaseStatus; was: CaseStatus }) =>
  next.status === "billing" && next.was !== "billing" && next.was !== "settled";

export async function saveCase(input: CaseInput): Promise<ActionResult> {
  const ctx = await getSessionContext();
  const { supabase, org } = ctx;
  if (!canManageCases(ctx)) return fail(NO_PERMISSION);
  const subject = input.subject?.trim();
  if (!subject) return fail("กรุณากรอกหัวข้อเคส");

  const next = await nextStatus(
    ctx,
    input.id ?? null,
    input.status || "open",
    input.company_id || null
  );
  if ("error" in next) return fail(next.error);

  // De-duplicate the affected-assets list; keep the last condition given.
  const assetMap = new Map<string, AssetCondition | null>();
  for (const a of input.assets ?? []) {
    if (a?.equipment_id) assetMap.set(a.equipment_id, a.condition ?? null);
  }
  const assetList = [...assetMap.entries()].map(([equipment_id, condition]) => ({
    equipment_id,
    condition,
  }));

  // The SLA. A priority with no due time given gets the one it proposes,
  // counted from when the case came in (now, for a case with no date yet).
  // A caller that does not send the field leaves the case's SLA as it is.
  const caseDate = bangkokInputToIso(input.case_date);
  const touchesSla = input.sla_priority !== undefined;
  const slaPriority = isSlaPriority(input.sla_priority) ? input.sla_priority : null;
  if (input.sla_priority && !slaPriority) return fail("ระดับ SLA ไม่ถูกต้อง");
  let slaDue = slaPriority ? bangkokInputToIso(input.sla_due_at) : null;
  if (slaPriority && !slaDue) slaDue = proposedDue(slaPriority, caseDate ?? new Date());
  if (slaDue && caseDate && Date.parse(slaDue) < Date.parse(caseDate))
    return fail("กำหนดเวลา SLA ต้องไม่ก่อนวันที่รับเคส");

  const payload = {
    org_id: org.id,
    subject,
    status: next.status,
    case_type: input.case_type?.trim() || null,
    case_from: input.case_from?.trim() || null,
    customer_wo_ref: input.customer_wo_ref?.trim() || null,
    note: input.note?.trim() || null,
    action: input.action?.trim() || null,
    employee: input.employee?.trim() || null,
    team: input.team?.trim() || null,
    company_id: input.company_id || null,
    contact_id: input.contact_id || null,
    site_id: input.site_id || null,
    supporter_id: input.supporter_id || null,
    // First affected asset mirrored here for backward compatibility.
    equipment_id: assetList[0]?.equipment_id ?? null,
    case_date: caseDate,
    ...(touchesSla ? { sla_priority: slaPriority, sla_due_at: slaDue } : {}),
  };

  // Reconcile the case ↔ asset links, then apply each reported condition to the
  // asset's operating status (a retired asset stays retired).
  async function syncCaseAssets(caseId: string): Promise<string | null> {
    // What the case already said about each asset. A condition is applied to
    // the asset only when it is NEWLY reported — a fresh link, or a changed
    // condition. Every save re-sends the whole list, and re-applying it would
    // undo what happened since: the repair job that restored the asset to
    // operational, or a dispatcher's manual change on the asset page.
    const { data: before, error: readErr } = await supabase
      .from("case_assets")
      .select("equipment_id, condition")
      .eq("org_id", org.id)
      .eq("case_id", caseId);
    if (readErr) return readErr.message;
    const previous = new Map(
      (before ?? []).map((r) => [r.equipment_id as string, (r.condition as string | null) ?? null])
    );

    // Replace the whole set: drop links no longer present, upsert the rest.
    const keepIds = assetList.map((a) => a.equipment_id);
    let del = supabase
      .from("case_assets")
      .delete()
      .eq("org_id", org.id)
      .eq("case_id", caseId);
    if (keepIds.length) del = del.not("equipment_id", "in", `(${keepIds.join(",")})`);
    const { error: delErr } = await del;
    if (delErr) return delErr.message;

    if (assetList.length) {
      const { error: upErr } = await supabase.from("case_assets").upsert(
        assetList.map((a) => ({
          org_id: org.id,
          case_id: caseId,
          equipment_id: a.equipment_id,
          condition: a.condition,
        })),
        { onConflict: "case_id,equipment_id" }
      );
      if (upErr) return upErr.message;
    }

    // A closed case reports nothing new about its assets.
    if (isCaseClosed(payload.status)) return null;

    // Independent per-asset updates — run them together, not one by one.
    const results = await Promise.all(
      assetList
        .filter(
          (a) =>
            a.condition &&
            (!previous.has(a.equipment_id) || previous.get(a.equipment_id) !== a.condition)
        )
        .map((a) =>
          supabase
            .from("equipment")
            .update({ status: a.condition })
            .eq("id", a.equipment_id)
            .eq("org_id", org.id)
            .neq("status", "retired")
        )
    );
    const firstErr = results.find((r) => r.error)?.error;
    return firstErr ? firstErr.message : null;
  }

  const caseId = input.id;
  if (caseId) {
    // `dept_code` is deliberately absent from `payload`: the code was built
    // from it at insert, and moving one without the other would leave a case
    // filed under a department its own number does not name.
    const { data: updated, error } = await supabase
      .from("cases")
      .update(payload)
      .eq("id", caseId)
      .eq("org_id", org.id)
      .select("id");
    if (error) return fail(error.message);
    if (!updated?.length) return fail("ไม่พบเคสนี้ในองค์กรของคุณ");
    if (entersBilling(next)) await notifyBilling(org.id, caseId, ctx.userId);
    const aErr = await syncCaseAssets(caseId);
    if (aErr) return fail("บันทึกเคสแล้ว แต่จัดการ Asset ไม่สำเร็จ: " + aErr);
    // "layout" also refreshes the per-case pages under /cases/[id].
  revalidatePath("/cases", "layout");
    revalidatePath("/assets");
    return ok(caseId);
  }
  const { data: created, error } = await supabase
    .from("cases")
    .insert({
      ...payload,
      // The trigger reads this, builds the code from it, and hands back a
      // serial for that department and month.
      dept_code: CASE_DEPTS.includes(input.dept_code as CaseDept)
        ? (input.dept_code as CaseDept)
        : DEFAULT_CASE_DEPT,
    })
    .select("id")
    .single();
  if (error) return fail(error.message);
  if (entersBilling(next)) await notifyBilling(org.id, created.id, ctx.userId);
  const aErr = await syncCaseAssets(created.id);
  if (aErr) return fail("บันทึกเคสแล้ว แต่จัดการ Asset ไม่สำเร็จ: " + aErr);

  // "layout" also refreshes the per-case pages under /cases/[id].
  revalidatePath("/cases", "layout");
  revalidatePath("/assets");
  // Return the id so the client can upload queued attachments for a new case.
  return ok(created.id);
}

export type CaseSiteAsset = { id: string; name: string; site_id: string | null; status: string };

/**
 * One site's assets for the case form's checklist (retired ones left out),
 * loaded as the site is picked — rather than the whole register (~6,500 rows)
 * riding along with every render of /cases, every search and every refresh.
 */
export async function loadCaseSiteAssets(
  siteId: string
): Promise<{ ok: true; data: CaseSiteAsset[] } | { ok: false; error: string }> {
  const ctx = await getSessionContext();
  if (!canManageCases(ctx)) return { ok: false, error: NO_PERMISSION };
  try {
    const list = await fetchAll<{
      id: string;
      name: string;
      site_id: string | null;
      status: string | null;
      serial_number: string | null;
    }>(
      () =>
        ctx.supabase
          .from("equipment")
          .select("id, name, site_id, status, serial_number")
          .eq("org_id", ctx.org.id)
          .eq("site_id", siteId)
          .neq("status", "retired")
          .order("code")
          .order("id") as never
    );
    return {
      ok: true,
      data: list.map((a) => ({
        id: a.id,
        name: `${a.name}${a.serial_number ? ` · ${a.serial_number}` : ""}`,
        site_id: a.site_id ?? null,
        status: a.status ?? "operational",
      })),
    };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "โหลดรายการเครื่องไม่สำเร็จ" };
  }
}

/**
 * Creates a contact from a name and a phone number, and hands back its id.
 *
 * Whoever opens a case is usually on the phone to the person reporting the
 * fault, and that person is regularly not in the CRM yet. Leaving a half-written
 * case to go and add them properly is how the case stops getting written, so
 * the two things anybody has to hand are enough. The rest of the record can be
 * filled in from /contacts whenever somebody gets to it.
 */
export async function quickAddContact(input: {
  name: string;
  phone?: string;
  company_id?: string | null;
}): Promise<ActionResult> {
  const ctx = await getSessionContext();
  if (!canManageCases(ctx)) return fail(NO_PERMISSION);
  const name = input.name?.trim();
  if (!name) return fail("กรุณากรอกชื่อผู้ติดต่อ");

  // The table keeps a first name and a last name; someone typing into a case
  // form types one string, and the first space is the only split they mean.
  const cut = name.indexOf(" ");
  const first = cut === -1 ? name : name.slice(0, cut);
  const last = cut === -1 ? null : name.slice(cut + 1).trim() || null;

  const { data, error } = await ctx.supabase
    .from("contacts")
    .insert({
      org_id: ctx.org.id,
      first_name: first,
      last_name: last,
      phone: input.phone?.trim() || null,
      company_id: input.company_id || null,
    })
    .select("id")
    .single();
  if (error) return fail(error.message);

  revalidatePath("/contacts");
  // "layout" also refreshes the per-case pages under /cases/[id].
  revalidatePath("/cases", "layout");
  return ok(data.id as string);
}

export async function updateCaseStatus(
  id: string,
  status: CaseStatus
): Promise<ActionResult> {
  const ctx = await getSessionContext();
  const { supabase, org } = ctx;
  // Accounting may bill a quoted case and record payment without otherwise managing cases.
  if (!canManageCases(ctx) && !canSettleCases(ctx.isAdmin, ctx.appRoles)) return fail(NO_PERMISSION);
  const next = await nextStatus(ctx, id, status);
  if ("error" in next) return fail(next.error);
  const { data: updated, error } = await supabase
    .from("cases")
    .update({ status: next.status })
    .eq("id", id)
    .eq("org_id", org.id)
    // The move was checked against this status; someone may have changed it since.
    .eq("status", next.was)
    .select("id");
  if (error) return fail(error.message);
  if (!updated?.length) return fail("สถานะเคสเพิ่งถูกเปลี่ยนโดยคนอื่น — โหลดหน้าใหม่แล้วลองอีกครั้ง");
  if (entersBilling(next)) await notifyBilling(org.id, id, ctx.userId);
  // "layout" also refreshes the per-case pages under /cases/[id].
  revalidatePath("/cases", "layout");
  return ok();
}

export async function deleteCase(id: string): Promise<ActionResult> {
  const ctx = await getSessionContext();
  if (!canManageCases(ctx)) return fail(NO_PERMISSION);
  const { error } = await ctx.supabase
    .from("cases")
    .delete()
    .eq("id", id)
    .eq("org_id", ctx.org.id);
  if (error) return fail(error.message);
  // "layout" also refreshes the per-case pages under /cases/[id].
  revalidatePath("/cases", "layout");
  return ok();
}

// ---- Attachments (photos / PDFs, e.g. repair-notice letters) ---------------
export async function addCaseAttachment(
  caseId: string,
  path: string,
  name: string,
  mime: string
): Promise<ActionResult> {
  const ctx = await getSessionContext();
  if (!canManageCases(ctx)) return fail(NO_PERMISSION);
  // The file must sit in this case's own folder — deleteCaseAttachment later
  // removes whatever path the row holds.
  if (!isOwnStoragePath(path, ctx.org.id, caseId))
    return fail("ไฟล์ไม่ได้อยู่ในโฟลเดอร์ของเคสนี้");
  // The parent case must be ours — org_id on the attachment alone would let a
  // row be filed under one org while hanging off another org's case.
  const { data: parent, error: pErr } = await ctx.supabase
    .from("cases")
    .select("id")
    .eq("id", caseId)
    .eq("org_id", ctx.org.id)
    .maybeSingle();
  if (pErr) return fail(pErr.message);
  if (!parent) return fail("ไม่พบเคสนี้ในองค์กรของคุณ");
  const { error } = await ctx.supabase.from("case_attachments").insert({
    org_id: ctx.org.id,
    case_id: caseId,
    path,
    name: name || null,
    mime: mime || null,
  });
  if (error) return fail(error.message);
  // "layout" also refreshes the per-case pages under /cases/[id].
  revalidatePath("/cases", "layout");
  return ok();
}

export async function deleteCaseAttachment(id: string): Promise<ActionResult> {
  const ctx = await getSessionContext();
  if (!canManageCases(ctx)) return fail(NO_PERMISSION);
  // DB row first; an orphaned storage object is harmless by contrast. The
  // storage path comes from the deleted row itself — never from the caller,
  // who could otherwise aim it at any object in the bucket.
  const { data: deleted, error } = await ctx.supabase
    .from("case_attachments")
    .delete()
    .eq("id", id)
    .eq("org_id", ctx.org.id)
    .select("path");
  if (error) return fail(error.message);
  const path = deleted?.[0]?.path;
  if (path) await ctx.supabase.storage.from("case-files").remove([path]);
  // "layout" also refreshes the per-case pages under /cases/[id].
  revalidatePath("/cases", "layout");
  return ok();
}
