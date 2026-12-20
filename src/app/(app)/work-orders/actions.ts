"use server";

import { randomBytes } from "node:crypto";
import { revalidatePath } from "next/cache";
import { getSessionContext } from "@/lib/data";
import { type ActionResult, ok, fail } from "@/lib/action-result";
import { canApproveJobs, isTechnicianOnly } from "@/lib/roles";
import { isOwnStoragePath } from "@/lib/storage-path";
import { bangkokInputToIso, fmtDateTimeSec } from "@/lib/format";
import { coordsFromMapUrl } from "@/lib/geo";
import { CODE_ALPHABET } from "@/lib/photo-code";
import { validPicture, type PictureCells } from "@/lib/photo-seal";
import type { StampInfo } from "@/lib/photo-stamp";
import { createAdminClient } from "@/lib/supabase/admin";
import { SERVICE_BOARDS } from "@/lib/departments";
import { DEFAULT_WO_TYPE, WORK_DONE, woCode } from "./constants";
import {
  loadJobSnapshot,
  notifyDeclined,
  notifyJob,
  notifyReview,
  type JobNotice,
} from "@/lib/push";
import type {
  WorkOrderPriority,
  WorkOrderStatus,
  WorkOrderType,
} from "@/lib/database.types";

export type WorkOrderInput = {
  id?: string;
  title: string;
  type: WorkOrderType;
  status: WorkOrderStatus;
  priority: WorkOrderPriority;
  job_class?: string | null;
  billing?: string | null;
  asset_id?: string | null;
  asset_ids?: string[];
  board_key?: string | null;
  site_id?: string | null;
  case_id?: string | null;
  contract_id?: string | null;
  /** Raised for one round of a contract: the visit it serves. */
  visit_id?: string | null;
  company_id?: string | null;
  contact_id?: string | null;
  technician_id?: string | null;
  site_address?: string;
  site_map_url?: string;
  scheduled_start?: string | null;
  scheduled_end?: string | null;
  description?: string;
};

const oneOf = (v: string | null | undefined, allowed: string[]) =>
  v && allowed.includes(v) ? v : null;

// Schedule values come from the date pickers as Bangkok wall-clock strings.
const iso = bangkokInputToIso;

/** Replace a work order's linked assets (M2M). Returns an error message or null. */
async function syncAssets(
  supabase: Awaited<ReturnType<typeof getSessionContext>>["supabase"],
  orgId: string,
  workOrderId: string,
  assetIds: string[]
): Promise<string | null> {
  const unique = [...new Set(assetIds.filter(Boolean))];
  // Insert first so a failure doesn't leave the WO with zero assets.
  if (unique.length) {
    const { error: insErr } = await supabase.from("work_order_assets").upsert(
      unique.map((equipment_id) => ({
        org_id: orgId,
        work_order_id: workOrderId,
        equipment_id,
      })),
      { onConflict: "work_order_id,equipment_id" }
    );
    if (insErr) return insErr.message;
  }
  // Then drop any links no longer selected.
  let del = supabase
    .from("work_order_assets")
    .delete()
    .eq("org_id", orgId)
    .eq("work_order_id", workOrderId);
  if (unique.length) del = del.not("equipment_id", "in", `(${unique.join(",")})`);
  const { error: delErr } = await del;
  if (delErr) return delErr.message;
  return null;
}

/** A field-only technician works jobs; they don't create, edit or delete them. */
const NO_EDIT = "ช่างไม่มีสิทธิ์สร้าง แก้ไข หรือลบใบสั่งงาน";

/**
 * Only an admin or a dispatcher signs a job off as เสร็จสิ้น. Anyone else
 * closing it sends it to ตรวจสอบ, where one of them looks it over. A job already signed off stays so:
 * editing its description is not closing it again.
 */
function closeAs(mayApprove: boolean, status: WorkOrderStatus, was?: string | null): WorkOrderStatus {
  if (status !== "completed" || mayApprove || was === "completed") return status;
  return "review";
}

const isDone = (s: string | null | undefined) => WORK_DONE.includes(s as WorkOrderStatus);

export async function saveWorkOrder(input: WorkOrderInput): Promise<ActionResult> {
  const ctx = await getSessionContext();
  const { supabase, org, userId } = ctx;
  if (!ctx.isAdmin && isTechnicianOnly(ctx.appRoles)) return fail(NO_EDIT);
  const title = input.title?.trim();
  if (!title) return fail("กรุณากรอกชื่องาน");

  const assetIds = input.asset_ids ?? (input.asset_id ? [input.asset_id] : []);

  const startIso = iso(input.scheduled_start);
  let endIso = iso(input.scheduled_end);
  // Guard against an inverted range slipping through.
  if (startIso && endIso && endIso < startIso) endIso = null;

  const payload: Record<string, unknown> = {
    org_id: org.id,
    title,
    type: input.type || DEFAULT_WO_TYPE,
    status: closeAs(canApproveJobs(ctx.isAdmin, ctx.appRoles), input.status || "new"),
    priority: input.priority || "normal",
    job_class: oneOf(input.job_class, ["CM", "PM"]),
    billing: oneOf(input.billing, ["warranty", "contract", "paid"]),
    asset_id: assetIds[0] ?? null, // keep the single column pointing at the first
    board_key: oneOf(input.board_key, SERVICE_BOARDS.map((b) => b.value)),
    site_id: input.site_id || null,
    case_id: input.case_id || null,
    contract_id: input.contract_id || null,
    company_id: input.company_id || null,
    contact_id: input.contact_id || null,
    technician_id: input.technician_id || null,
    site_address: input.site_address?.trim() || null,
    site_map_url: input.site_map_url?.trim() || null,
    scheduled_start: startIso,
    scheduled_end: endIso,
    description: input.description?.trim() || null,
  };
  // A job raised for a case is worked on the case's board when the form
  // leaves Service Board empty — otherwise it is on no board at all, and the
  // Service Board shows the case open with no job under it.
  if (!payload.board_key && payload.case_id) {
    const { data: c } = await supabase
      .from("cases")
      .select("dept_code")
      .eq("id", payload.case_id as string)
      .eq("org_id", org.id)
      .maybeSingle();
    payload.board_key = oneOf(c?.dept_code, SERVICE_BOARDS.map((b) => b.value));
  }
  if (input.id) {
    // completed_at marks the moment the job FINISHED — stamp it only on the
    // transition into completed. Editing a long-finished job's description
    // must not restamp its history (or re-trigger the asset restore).
    const { data: existing, error: exErr } = await supabase
      .from("work_orders")
      .select("status, technician_id, scheduled_start, priority")
      .eq("id", input.id)
      .eq("org_id", org.id)
      .maybeSingle();
    if (exErr) return fail(exErr.message);
    if (!existing) return fail("ไม่พบใบสั่งงานนี้ในองค์กรของคุณ");
    payload.status = closeAs(canApproveJobs(ctx.isAdmin, ctx.appRoles), input.status || "new", existing.status);
    // Closed by the technician (ตรวจสอบ) is when the work finished; signing it
    // off afterwards keeps that stamp rather than restamping it.
    const becameCompleted = isDone(payload.status as string) && !isDone(existing.status);
    if (becameCompleted) payload.completed_at = new Date().toISOString();
    else if (!isDone(payload.status as string) && isDone(existing.status))
      payload.completed_at = null;
    // "Accepted" belongs to the technician who pressed รับงาน. Hand the job to
    // someone else and it is theirs to accept — otherwise it lands on the new
    // technician's phone as already taken, with no รับงาน button, and the
    // dispatcher sees the previous person's acceptance time.
    if ((existing.technician_id ?? null) !== payload.technician_id) {
      payload.accepted_at = null;
      payload.accepted_by = null;
    }

    const { error } = await supabase
      .from("work_orders")
      .update(payload)
      .eq("id", input.id)
      .eq("org_id", org.id);
    if (error) return fail(error.message);
    const aErr = await syncAssets(supabase, org.id, input.id, assetIds);
    if (aErr) return fail(aErr);
    if (becameCompleted) {
      const rErr = await restoreAssetsOnComplete(supabase, org.id, input.id);
      if (rErr) return fail("บันทึกงานแล้ว แต่ปรับสถานะเครื่องไม่สำเร็จ: " + rErr);
    }
    const cErr = await startCase(supabase, org.id, payload);
    if (cErr) return fail("บันทึกงานแล้ว แต่ปรับสถานะเคสไม่สำเร็จ: " + cErr);
    if (
      (payload.status === "completed" || payload.status === "cancelled") &&
      payload.status !== existing.status
    ) {
      const rcErr = await reviewCase(supabase, org.id, input.id);
      if (rcErr) return fail("บันทึกงานแล้ว แต่ปรับสถานะเคสไม่สำเร็จ: " + rcErr);
    }
    const notices = editNotices(
      existing,
      {
        status: payload.status as WorkOrderStatus,
        technician_id: payload.technician_id as string | null,
        scheduled_start: startIso,
        priority: payload.priority as string,
      },
      await crewOf(supabase, org.id, input.id)
    );
    if (notices.length) {
      await notifyJob(org.id, notices, await loadJobSnapshot(org.id, input.id), userId);
    }
    revalidatePath(`/work-orders/${input.id}`, "layout");
    revalidatePath("/my-jobs");
  } else {
    if (isDone(payload.status as string)) payload.completed_at = new Date().toISOString();
    // New WO is owned by its creator (the Dispatcher).
    payload.owner_id = userId;
    const { data, error } = await supabase
      .from("work_orders")
      .insert(payload)
      .select("id")
      .single();
    if (error) return fail(error.message);
    const aErr = await syncAssets(supabase, org.id, data.id, assetIds);
    if (aErr) return fail(aErr);
    const cErr = await startCase(supabase, org.id, payload, true);
    if (cErr) return fail("สร้างใบสั่งงานแล้ว แต่ปรับสถานะเคสไม่สำเร็จ: " + cErr);
    if (payload.status === "completed") {
      const rcErr = await reviewCase(supabase, org.id, data.id);
      if (rcErr) return fail("สร้างใบสั่งงานแล้ว แต่ปรับสถานะเคสไม่สำเร็จ: " + rcErr);
    }
    if (payload.technician_id && !CLOSED.includes(payload.status as WorkOrderStatus)) {
      await notifyJob(
        org.id,
        [{ kind: "assigned", technicianId: payload.technician_id as string }],
        await loadJobSnapshot(org.id, data.id),
        userId
      );
    }
    // A job raised for a round of a contract is that round's evidence, so the
    // round points at it from the moment it exists.
    if (input.visit_id) {
      const { error: vErr } = await supabase
        .from("service_visits")
        .update({ work_order_id: data.id })
        .eq("id", input.visit_id)
        .eq("org_id", org.id);
      if (vErr) {
        // The job exists — say so, and say the round didn't get linked.
        return fail("สร้างใบสั่งงานแล้ว แต่ผูกกับรอบบริการไม่สำเร็จ: " + vErr.message);
      }
      if (input.contract_id) revalidatePath(`/service-contracts/${input.contract_id}`);
      revalidatePath("/service-contracts");
    }
    revalidatePath("/work-orders");
    revalidatePath("/service-board");
    return ok(data.id);
  }

  revalidatePath("/work-orders");
  revalidatePath("/service-board");
  return ok(input.id);
}

const CLOSED: WorkOrderStatus[] = ["review", "completed", "cancelled"];

/**
 * A case with a job raised for it is being worked on: เปิด becomes กำลังดำเนินการ.
 * A new job also takes a case back from ตรวจสอบ: there is more work to do before
 * it can be closed. Only a new one — editing a finished job on such a case
 * (a typo in its description) must not undo the move to ตรวจสอบ.
 * A case put on hold, or closed, was put there by someone and stays there; and
 * not for a job saved as cancelled, which is no work.
 * Returns an error message or null.
 */
async function startCase(
  supabase: Supabase,
  orgId: string,
  job: Record<string, unknown>,
  isNew = false
): Promise<string | null> {
  const caseId = job.case_id as string | null;
  if (!caseId || job.status === "cancelled") return null;
  const { data, error } = await supabase
    .from("cases")
    .update({ status: "in_progress" })
    .eq("id", caseId)
    .eq("org_id", orgId)
    .in("status", isNew ? ["open", "review"] : ["open"])
    .select("id");
  if (error) return error.message;
  if (data?.length) revalidatePath("/cases", "layout");
  return null;
}

/**
 * A case whose jobs are all signed off (เสร็จสิ้น) moves to ตรวจสอบ, for
 * someone to look it over and close it. Cancelled jobs count for nothing, but
 * a case with only cancelled jobs has had no work done and stays where it is.
 * Only from an open state: a case already closed is left alone.
 * Returns an error message or null.
 */
async function reviewCase(
  supabase: Supabase,
  orgId: string,
  workOrderId: string
): Promise<string | null> {
  const { data: wo, error: wErr } = await supabase
    .from("work_orders")
    .select("case_id")
    .eq("id", workOrderId)
    .eq("org_id", orgId)
    .maybeSingle();
  if (wErr) return wErr.message;
  const caseId = (wo?.case_id as string | null) ?? null;
  if (!caseId) return null;
  const { data: jobs, error: jErr } = await supabase
    .from("work_orders")
    .select("status")
    .eq("org_id", orgId)
    .eq("case_id", caseId);
  if (jErr) return jErr.message;
  const live = (jobs ?? []).filter((j) => j.status !== "cancelled");
  if (!live.length || live.some((j) => j.status !== "completed")) return null;
  const { data, error } = await supabase
    .from("cases")
    .update({ status: "review" })
    .eq("id", caseId)
    .eq("org_id", orgId)
    .in("status", ["open", "in_progress", "on_hold"])
    .select("id");
  if (error) return error.message;
  if (data?.length) revalidatePath("/cases", "layout");
  return null;
}

type JobState = {
  status: WorkOrderStatus | string;
  technician_id: string | null;
  scheduled_start: string | null;
  priority?: string | null;
};

/** Same instant, whatever the spelling ("+00:00" from Postgres, "Z" from us). */
const sameTime = (a: string | null, b: string | null) =>
  (a ? new Date(a).getTime() : null) === (b ? new Date(b).getTime() : null);

type Supabase = Awaited<ReturnType<typeof getSessionContext>>["supabase"];

/** The helpers on a job's crew (work_order_technicians), by technician id. */
async function crewOf(supabase: Supabase, orgId: string, workOrderId: string): Promise<string[]> {
  const { data } = await supabase
    .from("work_order_technicians")
    .select("technician_id")
    .eq("org_id", orgId)
    .eq("work_order_id", workOrderId);
  return (data ?? []).map((r) => r.technician_id as string);
}

/** The crew minus the leads, each once: whoever is told as a helper. */
const helpersOf = (crew: string[], leads: (string | null)[]) =>
  [...new Set(crew)].filter((t) => t && !leads.includes(t));

/**
 * What helpers are told when a job's crew list changes. Only before the work
 * starts (new or scheduled): the list is mostly filled in at the end, on the
 * service report, as a record of who came, and by then being "added" is not
 * news to anyone. The lead is never told as a helper.
 */
function crewNotices(
  status: WorkOrderStatus,
  lead: string | null,
  before: string[],
  after: string[]
): JobNotice[] {
  if (status !== "new" && status !== "scheduled") return [];
  const was = new Set(helpersOf(before, [lead]));
  const now = new Set(helpersOf(after, [lead]));
  return [
    ...[...now].filter((t) => !was.has(t)).map((t): JobNotice => ({ kind: "assigned", technicianId: t, helper: true })),
    ...[...was].filter((t) => !now.has(t)).map((t): JobNotice => ({ kind: "crew_removed", technicianId: t, helper: true })),
  ];
}

/**
 * What the technicians on a job are told when the job form saves it. One
 * notice each: given a job at a new time, the new technician hears only that
 * the job is theirs (with its time). Saving a job as completed tells nobody.
 *
 * The crew hears what concerns the whole job (moved, called off, brought
 * back), not a change of lead. The form doesn't edit the crew, so `crew` is
 * the same before and after.
 */
function editNotices(before: JobState, after: JobState, crew: string[] = []): JobNotice[] {
  const was = before.technician_id ?? null;
  const now = after.technician_id ?? null;
  const wasOpen = !CLOSED.includes(before.status as WorkOrderStatus);
  const helpers = (kind: JobNotice["kind"]): JobNotice[] =>
    helpersOf(crew, [was, now]).map((t) => ({ kind, technicianId: t, helper: true }));
  if (isDone(after.status)) return [];
  if (after.status === "cancelled") {
    if (!wasOpen) return [];
    return [
      ...[...new Set([was, now])]
        .filter(Boolean)
        .map((t): JobNotice => ({ kind: "cancelled", technicianId: t })),
      ...helpers("cancelled"),
    ];
  }
  if (!wasOpen) {
    // A cancelled job brought back is news to everyone on it.
    return [...(now ? [{ kind: "assigned" as const, technicianId: now }] : []), ...helpers("assigned")];
  }
  const out: JobNotice[] = [];
  const moved = !sameTime(before.scheduled_start, after.scheduled_start);
  if (was !== now) {
    if (was) out.push({ kind: "removed", technicianId: was });
    if (now) out.push({ kind: "assigned", technicianId: now });
  } else if (now && moved) {
    out.push({ kind: "rescheduled", technicianId: now });
  }
  if (moved) out.push(...helpers("rescheduled"));
  // Turned ด่วน on a later save: everyone still on the job hears it, unless
  // they are already being told something this save (which says ด่วน! too).
  if (after.priority === "urgent" && before.priority !== "urgent") {
    const told = new Set(out.map((n) => n.technicianId));
    if (now && !told.has(now)) out.push({ kind: "made_urgent", technicianId: now });
    for (const h of helpers("made_urgent")) if (!told.has(h.technicianId)) out.push(h);
  }
  return out;
}

/**
 * When a work order completes, machines it covered that were reported
 * degraded/down go back to operational (retired assets are left alone).
 * Returns an error message or null — a silent failure here leaves the fleet
 * register showing a repaired machine as still down.
 */
async function restoreAssetsOnComplete(
  supabase: Awaited<ReturnType<typeof getSessionContext>>["supabase"],
  orgId: string,
  workOrderId: string
): Promise<string | null> {
  const [woRes, linksRes] = await Promise.all([
    supabase.from("work_orders").select("asset_id").eq("id", workOrderId).maybeSingle(),
    supabase
      .from("work_order_assets")
      .select("equipment_id")
      .eq("work_order_id", workOrderId),
  ]);
  if (woRes.error) return woRes.error.message;
  if (linksRes.error) return linksRes.error.message;
  const ids = new Set<string>();
  if (woRes.data?.asset_id) ids.add(woRes.data.asset_id as string);
  (linksRes.data ?? []).forEach((l) => ids.add(l.equipment_id as string));
  if (ids.size === 0) return null;
  const { error } = await supabase
    .from("equipment")
    .update({ status: "operational" })
    .in("id", [...ids])
    .eq("org_id", orgId)
    .in("status", ["degraded", "down"]);
  if (error) return error.message;
  revalidatePath("/assets");
  return null;
}

/**
 * The technician record for the signed-in user, or null. A member is "field
 * only" when Technician is their sole role — those users may act on the jobs
 * assigned to them and nothing else.
 */
async function myTechnicianId(
  ctx: Awaited<ReturnType<typeof getSessionContext>>
): Promise<string | null> {
  const { data } = await ctx.supabase
    .from("technicians")
    .select("id")
    .eq("org_id", ctx.org.id)
    .eq("user_id", ctx.userId)
    .maybeSingle();
  return (data?.id as string) ?? null;
}

const NOT_YOURS = "ใบสั่งงานนี้ไม่ได้มอบหมายให้คุณ";

/**
 * Guard for every per-job action: the job must exist in the caller's org
 * (anyone), and a field-only technician may only touch their own job.
 * The two lookups don't depend on each other, so they run together.
 */
async function assertMayWork(
  ctx: Awaited<ReturnType<typeof getSessionContext>>,
  workOrderId: string
): Promise<string | null> {
  const fieldTech = !ctx.isAdmin && isTechnicianOnly(ctx.appRoles);
  const [techId, woRes] = await Promise.all([
    fieldTech ? myTechnicianId(ctx) : Promise.resolve(null),
    ctx.supabase
      .from("work_orders")
      .select("technician_id")
      .eq("id", workOrderId)
      .eq("org_id", ctx.org.id)
      .maybeSingle(),
  ]);
  if (woRes.error) return woRes.error.message;
  if (!woRes.data) return "ไม่พบใบสั่งงานนี้ในองค์กรของคุณ";
  if (!fieldTech) return null;
  return techId && woRes.data.technician_id === techId ? null : NOT_YOURS;
}

/** The assigned technician acknowledges the job ("กดรับงาน"). */
export async function acceptWorkOrder(id: string): Promise<ActionResult> {
  const ctx = await getSessionContext();
  const { supabase, org, userId } = ctx;

  // Both lookups need only the session — run them together.
  const [techId, woRes] = await Promise.all([
    myTechnicianId(ctx),
    supabase
      .from("work_orders")
      .select("technician_id, accepted_at")
      .eq("id", id)
      .eq("org_id", org.id)
      .maybeSingle(),
  ]);
  if (woRes.error) return fail(woRes.error.message);
  const wo = woRes.data;
  if (!wo) return fail("ไม่พบใบสั่งงาน");
  // Only the technician it was assigned to can accept it — not an admin on
  // their behalf, otherwise the timestamp would not mean anything.
  if (!techId || wo.technician_id !== techId) return fail(NOT_YOURS);
  if (wo.accepted_at) return ok(id); // already accepted, nothing to do

  const { error } = await supabase
    .from("work_orders")
    .update({ accepted_at: new Date().toISOString(), accepted_by: userId })
    .eq("id", id)
    .eq("org_id", org.id);
  if (error) return fail(error.message);
  await recordResponse(ctx, id, techId, "accepted", null);
  revalidatePath("/my-jobs");
  revalidatePath("/work-orders");
  revalidatePath(`/work-orders/${id}`);
  revalidatePath("/service-board");
  return ok(id);
}

/**
 * Adds a technician's answer to their record (work_order_responses). The
 * label is taken now, so the record still reads after the job is deleted.
 * A failure is returned, not thrown: the answer itself has already been saved.
 */
async function recordResponse(
  ctx: Awaited<ReturnType<typeof getSessionContext>>,
  workOrderId: string,
  technicianId: string,
  response: "accepted" | "declined",
  reason: string | null
): Promise<string | null> {
  const { data: wo } = await ctx.supabase
    .from("work_orders")
    .select("number, report_no, title")
    .eq("id", workOrderId)
    .maybeSingle();
  const { error } = await ctx.supabase.from("work_order_responses").insert({
    org_id: ctx.org.id,
    work_order_id: workOrderId,
    technician_id: technicianId,
    response,
    reason,
    job_label: wo
      ? `${woCode({ number: wo.number as number | null, report_no: wo.report_no as string | null })} · ${wo.title}`
      : "",
    created_by: ctx.userId,
  });
  if (error) console.error("[work-orders] could not record the response", error);
  return error?.message ?? null;
}

/** What a decline's reason may be at most; a note, not a report. */
const DECLINE_REASON_MAX = 500;

/**
 * The assigned technician turns the job down ("ปฏิเสธ"), saying why. It comes
 * off them — no technician, no acceptance — so it reads as waiting for one
 * again, and whoever raised it is told. Only before work starts: a job under
 * way or finished is not declined, it is handed over or reopened.
 */
export async function declineWorkOrder(id: string, reason: string): Promise<ActionResult> {
  const ctx = await getSessionContext();
  const { supabase, org, userId } = ctx;
  const why = reason?.trim().slice(0, DECLINE_REASON_MAX) ?? "";
  if (!why) return fail("กรุณาระบุเหตุผลที่ปฏิเสธงาน");

  const [techId, woRes] = await Promise.all([
    myTechnicianId(ctx),
    supabase
      .from("work_orders")
      .select("technician_id, status, owner_id")
      .eq("id", id)
      .eq("org_id", org.id)
      .maybeSingle(),
  ]);
  if (woRes.error) return fail(woRes.error.message);
  const wo = woRes.data;
  if (!wo) return fail("ไม่พบใบสั่งงาน");
  // Only the technician it was given to; nobody declines on their behalf.
  if (!techId || wo.technician_id !== techId) return fail(NOT_YOURS);
  if (!["new", "scheduled", "on_hold"].includes(wo.status as string)) {
    return fail("งานนี้เริ่มไปแล้วหรือปิดแล้ว ปฏิเสธไม่ได้ — แจ้งผู้จ่ายงานแทน");
  }

  // Read before the change: afterwards the job no longer names them.
  const job = await loadJobSnapshot(org.id, id);
  const { error } = await supabase
    .from("work_orders")
    .update({ technician_id: null, accepted_at: null, accepted_by: null })
    .eq("id", id)
    .eq("org_id", org.id);
  if (error) return fail(error.message);
  // The job no longer remembers them; their record does.
  const rErr = await recordResponse(ctx, id, techId, "declined", why);
  if (rErr) return fail("ปฏิเสธงานแล้ว แต่บันทึกประวัติไม่สำเร็จ: " + rErr);

  const { data: me } = await supabase
    .from("technicians")
    .select("name, nickname")
    .eq("id", techId)
    .maybeSingle();
  await notifyDeclined(
    org.id,
    job,
    (wo.owner_id as string | null) ?? null,
    (me?.nickname as string) || (me?.name as string) || "ช่าง",
    why,
    userId
  );

  revalidatePath("/my-jobs");
  revalidatePath("/work-orders");
  revalidatePath(`/work-orders/${id}`, "layout");
  revalidatePath("/service-board");
  revalidatePath(`/technicians/${techId}`);
  return ok(id);
}

export async function updateWorkOrderStatus(
  id: string,
  asked: WorkOrderStatus
): Promise<ActionResult> {
  const ctx = await getSessionContext();
  const { supabase, org } = ctx;

  const denied = await assertMayWork(ctx, id);
  if (denied) return fail(denied);

  /**
   * A job is not finished until the customer has put their name to it. Enforced
   * here rather than only on the button, because the same status can be set
   * from the job page's dropdown — and a rule that lives in one screen is not a
   * rule. Cancelling is untouched: a job called off was never done.
   *
   * A job being back-entered as already finished goes in through the edit form,
   * which does not come through here.
   */
  // Read before the change: only a job that was open can be called off.
  const { data: before } = await supabase
    .from("work_orders")
    .select("status, technician_id, completed_at")
    .eq("id", id)
    .eq("org_id", org.id)
    .maybeSingle();

  // ปิดงาน by a technician waits at ตรวจสอบ for an admin to sign it off.
  const status = closeAs(canApproveJobs(ctx.isAdmin, ctx.appRoles), asked, before?.status as string | null);
  if (asked === "completed" && status === "review" && before?.status === "review") {
    return fail("งานนี้รอตรวจสอบ — เฉพาะแอดมินหรือผู้จ่ายงานเปลี่ยนเป็นเสร็จสิ้นได้");
  }

  if (isDone(status) && !isDone(before?.status as string | null)) {
    const { data: wo } = await supabase
      .from("work_orders")
      .select("signature_path")
      .eq("id", id)
      .eq("org_id", org.id)
      .maybeSingle();
    if (!wo?.signature_path) {
      return fail("ยังไม่มีลายเซ็นลูกค้า — ขอลายเซ็นก่อนจึงจะปิดงานได้");
    }
  }

  // The work finished when the technician closed it; an admin signing it off
  // afterwards keeps that time.
  const finishing = isDone(status) && !isDone(before?.status as string | null);
  const { error } = await supabase
    .from("work_orders")
    .update({
      status,
      completed_at: finishing
        ? new Date().toISOString()
        : isDone(status)
          ? ((before?.completed_at as string | null) ?? new Date().toISOString())
          : null,
    })
    .eq("id", id)
    .eq("org_id", org.id);
  if (error) return fail(error.message);
  if (finishing) {
    const rErr = await restoreAssetsOnComplete(supabase, org.id, id);
    if (rErr) return fail("ปิดงานแล้ว แต่ปรับสถานะเครื่องไม่สำเร็จ: " + rErr);
  }
  if ((status === "completed" || status === "cancelled") && before?.status !== status) {
    const rcErr = await reviewCase(supabase, org.id, id);
    if (rcErr) return fail("เปลี่ยนสถานะงานแล้ว แต่ปรับสถานะเคสไม่สำเร็จ: " + rcErr);
  }
  if (status === "review" && before?.status !== "review") {
    await notifyReview(
      org.id,
      await loadJobSnapshot(org.id, id),
      ctx.userId
    );
  }
  if (status === "cancelled" && before && !CLOSED.includes(before.status as WorkOrderStatus)) {
    const lead = (before.technician_id as string | null) ?? null;
    const notices: JobNotice[] = [
      ...(lead ? [{ kind: "cancelled" as const, technicianId: lead }] : []),
      ...helpersOf(await crewOf(supabase, org.id, id), [lead]).map(
        (t): JobNotice => ({ kind: "cancelled", technicianId: t, helper: true })
      ),
    ];
    if (notices.length) {
      await notifyJob(org.id, notices, await loadJobSnapshot(org.id, id), ctx.userId);
    }
  }
  // A contract's progress is read from its rounds' jobs, so a page showing it
  // has to be told when one of those jobs moves.
  revalidatePath("/service-contracts");
  revalidatePath("/my-jobs");
  revalidatePath("/work-orders");
  revalidatePath(`/work-orders/${id}`, "layout");
  revalidatePath("/service-board");
  return ok();
}

export async function deleteWorkOrder(id: string): Promise<ActionResult> {
  const ctx = await getSessionContext();
  if (!ctx.isAdmin && isTechnicianOnly(ctx.appRoles)) return fail(NO_EDIT);
  // Read what the technician will be told before the job is gone. A deleted
  // job that was still open is, for them, a cancelled one.
  const { data: before } = await ctx.supabase
    .from("work_orders")
    .select("status, technician_id")
    .eq("id", id)
    .eq("org_id", ctx.org.id)
    .maybeSingle();
  // The crew goes with the job, so it is read now too.
  const notices: JobNotice[] = [];
  if (before && !CLOSED.includes(before.status as WorkOrderStatus)) {
    const lead = (before.technician_id as string | null) ?? null;
    if (lead) notices.push({ kind: "deleted", technicianId: lead });
    for (const t of helpersOf(await crewOf(ctx.supabase, ctx.org.id, id), [lead])) {
      notices.push({ kind: "deleted", technicianId: t, helper: true });
    }
  }
  const tell = notices.length ? await loadJobSnapshot(ctx.org.id, id) : null;
  const { error } = await ctx.supabase
    .from("work_orders")
    .delete()
    .eq("id", id)
    .eq("org_id", ctx.org.id);
  if (error) return fail(error.message);
  if (tell) await notifyJob(ctx.org.id, notices, tell, ctx.userId);
  revalidatePath("/work-orders");
  revalidatePath("/my-jobs");
  revalidatePath("/service-board");
  return ok();
}

// ---- Parts replaced ---------------------------------------------------------
export async function addWorkOrderPart(
  workOrderId: string,
  name: string,
  qty: number,
  equipmentId?: string | null,
  unit?: string | null,
  unitPrice?: number | null,
  source: "material" | "store" | "labor" = "material",
  /** The catalogue item the line was picked from, if it was. */
  productId?: string | null
): Promise<ActionResult> {
  const ctx = await getSessionContext();
  const denied = await assertMayWork(ctx, workOrderId);
  if (denied) return fail(denied);

  const label = name?.trim();
  if (!label) return fail("กรุณากรอกชื่ออะไหล่");
  // A foreign key is checked without RLS, so an id from another org would
  // link; look it up in this org first.
  if (productId) {
    const { data: product } = await ctx.supabase
      .from("products")
      .select("id")
      .eq("id", productId)
      .eq("org_id", ctx.org.id)
      .maybeSingle();
    if (!product) return fail("ไม่พบอะไหล่นี้ในคลัง");
  }
  // "No price recorded" stays null — Number(null) is 0, which on a billed job
  // is a real (and wrong) price.
  const price = unitPrice == null ? null : Number(unitPrice);
  const { error } = await ctx.supabase.from("work_order_parts").insert({
    org_id: ctx.org.id,
    work_order_id: workOrderId,
    equipment_id: equipmentId || null,
    name: label,
    qty: Number.isFinite(qty) && qty > 0 ? qty : 1,
    unit: unit?.trim() || null,
    unit_price: price != null && Number.isFinite(price) && price >= 0 ? price : null,
    source: source === "store" || source === "labor" ? source : "material",
    product_id: productId || null,
  });
  if (error) return fail(error.message);
  // "layout" also refreshes the nested /report page these fields print on.
  revalidatePath(`/work-orders/${workOrderId}`, "layout");
  return ok();
}

/** The technician's note from site. Editable by whoever may work the job. */
export async function saveTechnicianRemark(
  workOrderId: string,
  remark: string
): Promise<ActionResult> {
  const ctx = await getSessionContext();
  const denied = await assertMayWork(ctx, workOrderId);
  if (denied) return fail(denied);

  const { error } = await ctx.supabase
    .from("work_orders")
    .update({ technician_remark: remark.trim() || null })
    .eq("id", workOrderId)
    .eq("org_id", ctx.org.id);
  if (error) return fail(error.message);
  // "layout" also refreshes the nested /report page these fields print on.
  revalidatePath(`/work-orders/${workOrderId}`, "layout");
  return ok();
}

/**
 * How the job was closed: the two codes and the two explanations, plus everyone
 * who stood on site.
 *
 * The codes are the point of the card — a year of them says which fault keeps
 * coming back and which fix holds — so they are kept as their own columns
 * rather than as sentences in a note nothing can count.
 */
export async function saveWorkOrderDiagnosis(
  workOrderId: string,
  patch: {
    fault_codes?: string[];
    repair_codes?: string[];
    causes?: string[];
    remedy?: string;
    technician_ids?: string[];
  }
): Promise<ActionResult> {
  const ctx = await getSessionContext();
  const denied = await assertMayWork(ctx, workOrderId);
  if (denied) return fail(denied);

  const update: Record<string, unknown> = {};
  for (const k of ["fault_codes", "repair_codes", "causes"] as const) {
    // Trimmed and de-duplicated here as well as in the field: the same tag typed
    // with a trailing space is the same tag, and only this end can be sure.
    if (k in patch) {
      const seen = new Set<string>();
      update[k] = (patch[k] ?? [])
        .map((t) => t.trim())
        .filter((t) => t && !seen.has(t.toLowerCase()) && seen.add(t.toLowerCase()));
    }
  }
  if ("remedy" in patch) update.remedy = patch.remedy?.trim() || null;
  if (Object.keys(update).length) {
    const { error } = await ctx.supabase
      .from("work_orders")
      .update(update)
      .eq("id", workOrderId)
      .eq("org_id", ctx.org.id);
    if (error) return fail(error.message);
  }

  if (patch.technician_ids) {
    const keep = [...new Set(patch.technician_ids.filter(Boolean))];
    // Who was on it, to tell only those added or taken off: the card sends
    // the whole crew on every save.
    const [crewBefore, { data: job }] = await Promise.all([
      crewOf(ctx.supabase, ctx.org.id, workOrderId),
      ctx.supabase
        .from("work_orders")
        .select("status, technician_id")
        .eq("id", workOrderId)
        .eq("org_id", ctx.org.id)
        .maybeSingle(),
    ]);
    // Replace the whole crew: drop whoever is no longer on it, then add the
    // rest. Doing it the other way round would briefly empty a job that failed.
    let del = ctx.supabase
      .from("work_order_technicians")
      .delete()
      .eq("work_order_id", workOrderId)
      .eq("org_id", ctx.org.id);
    if (keep.length) del = del.not("technician_id", "in", `(${keep.join(",")})`);
    const { error: dErr } = await del;
    if (dErr) return fail(dErr.message);

    if (keep.length) {
      const { error: iErr } = await ctx.supabase.from("work_order_technicians").upsert(
        keep.map((technician_id) => ({
          org_id: ctx.org.id,
          work_order_id: workOrderId,
          technician_id,
        })),
        { onConflict: "work_order_id,technician_id" }
      );
      if (iErr) return fail(iErr.message);
    }

    const notices = crewNotices(
      (job?.status as WorkOrderStatus) ?? "completed",
      (job?.technician_id as string | null) ?? null,
      crewBefore,
      keep
    );
    if (notices.length) {
      await notifyJob(ctx.org.id, notices, await loadJobSnapshot(ctx.org.id, workOrderId), ctx.userId);
    }
  }

  // "layout" also refreshes the nested /report page these fields print on.
  revalidatePath(`/work-orders/${workOrderId}`, "layout");
  return ok();
}

/**
 * The fields the printed service report asks for, saved together.
 *
 * One action rather than one per box: a technician fills the card in as a unit
 * and taps save once, and a partial patch is how a job ends up with a start
 * time and no finish. Only the keys sent are written, so the time card cannot
 * blank the mileage the other card just saved.
 */
export type ServiceReportPatch = {
  report_no?: string;
  customer_job_no?: string;
  billing?: string | null;
  work_kinds?: string[];
  started_at?: string | null;
  finished_at?: string | null;
  mileage_start?: number | null;
  mileage_end?: number | null;
};

const WORK_KINDS = ["installation", "repair", "cmn", "calibrate", "relocate", "pm"];
const BILLINGS = ["warranty", "contract", "paid"];

export async function saveServiceReport(
  workOrderId: string,
  patch: ServiceReportPatch
): Promise<ActionResult> {
  const ctx = await getSessionContext();
  const denied = await assertMayWork(ctx, workOrderId);
  if (denied) return fail(denied);

  const text = (v: string | undefined) => (v?.trim() ? v.trim() : null);
  const num = (v: number | null | undefined) =>
    v == null || !Number.isFinite(v) || v < 0 ? null : v;

  const update: Record<string, unknown> = {};
  if ("report_no" in patch) update.report_no = text(patch.report_no);
  if ("customer_job_no" in patch) update.customer_job_no = text(patch.customer_job_no);
  if ("billing" in patch)
    update.billing = patch.billing && BILLINGS.includes(patch.billing) ? patch.billing : null;
  if ("work_kinds" in patch)
    update.work_kinds = (patch.work_kinds ?? []).filter((k) => WORK_KINDS.includes(k));
  // Normalize through iso() like every other timestamp, and refuse an
  // inverted time card — the exact bad record this card exists to prevent.
  if ("started_at" in patch) update.started_at = iso(patch.started_at);
  if ("finished_at" in patch) update.finished_at = iso(patch.finished_at);
  if (
    typeof update.started_at === "string" &&
    typeof update.finished_at === "string" &&
    update.finished_at < update.started_at
  ) {
    return fail("เวลาเสร็จงานต้องไม่มาก่อนเวลาเริ่มงาน");
  }
  if ("mileage_start" in patch) update.mileage_start = num(patch.mileage_start);
  if ("mileage_end" in patch) update.mileage_end = num(patch.mileage_end);
  if (Object.keys(update).length === 0) return ok();

  const { error } = await ctx.supabase
    .from("work_orders")
    .update(update)
    .eq("id", workOrderId)
    .eq("org_id", ctx.org.id);
  if (error) return fail(error.message);
  // "layout" also refreshes the nested /report page these fields print on.
  revalidatePath(`/work-orders/${workOrderId}`, "layout");
  revalidatePath("/my-jobs");
  return ok();
}

// Photos and signatures must be uploaded into this job's own folder.
const BAD_PATH = "ไฟล์ไม่ได้อยู่ในโฟลเดอร์ของใบงานนี้";

/**
 * Records the customer's signature for a job.
 *
 * The drawing is already in storage by the time this runs — the browser puts it
 * there directly, as it does for photos — so this only says which file it is and
 * who put their name to it. Signing again replaces the reference; the previous
 * drawing stays in the bucket rather than being deleted out from under a page
 * that may still be showing it.
 */
export async function saveWorkOrderSignature(
  workOrderId: string,
  path: string,
  signedBy: string
): Promise<ActionResult> {
  const ctx = await getSessionContext();
  const denied = await assertMayWork(ctx, workOrderId);
  if (denied) return fail(denied);
  if (!isOwnStoragePath(path, ctx.org.id, workOrderId)) return fail(BAD_PATH);

  const { error } = await ctx.supabase
    .from("work_orders")
    .update({
      signature_path: path,
      signed_by: signedBy.trim() || null,
      signed_at: new Date().toISOString(),
    })
    .eq("id", workOrderId)
    .eq("org_id", ctx.org.id);
  if (error) return fail(error.message);
  // "layout" also refreshes the nested /report page these fields print on.
  revalidatePath(`/work-orders/${workOrderId}`, "layout");
  revalidatePath("/my-jobs");
  return ok();
}

export async function deleteWorkOrderPart(
  id: string,
  workOrderId: string
): Promise<ActionResult> {
  const ctx = await getSessionContext();
  const denied = await assertMayWork(ctx, workOrderId);
  if (denied) return fail(denied);
  // Scoped to the job assertMayWork checked: a part id from another job must
  // not be deletable by passing your own job's id alongside it.
  const { data: removed, error } = await ctx.supabase
    .from("work_order_parts")
    .delete()
    .eq("id", id)
    .eq("work_order_id", workOrderId)
    .eq("org_id", ctx.org.id)
    .select("id");
  if (error) return fail(error.message);
  if (!removed?.length) return fail("ไม่พบรายการนี้ในใบงานนี้");
  // "layout" also refreshes the nested /report page these fields print on.
  revalidatePath(`/work-orders/${workOrderId}`, "layout");
  return ok();
}

// ---- Photos ---------------------------------------------------------------
export async function addWorkOrderPhoto(
  workOrderId: string,
  path: string,
  section?: string
): Promise<ActionResult> {
  const ctx = await getSessionContext();
  const denied = await assertMayWork(ctx, workOrderId);
  if (denied) return fail(denied);
  if (!isOwnStoragePath(path, ctx.org.id, workOrderId)) return fail(BAD_PATH);
  // Land it at the end of the run rather than at position 0, where a photo
  // added to the last heading would otherwise drag that whole heading to the
  // top of the page. Two uploads racing for the same number is harmless —
  // created_at breaks the tie in the order they arrived.
  const { data: last } = await ctx.supabase
    .from("work_order_photos")
    .select("position")
    .eq("work_order_id", workOrderId)
    .order("position", { ascending: false })
    .limit(1);
  const { error } = await ctx.supabase.from("work_order_photos").insert({
    org_id: ctx.org.id,
    work_order_id: workOrderId,
    path,
    position: ((last?.[0]?.position as number) ?? -1) + 1,
    section: section?.trim() || null,
  });
  if (error) return fail(error.message);
  // "layout" also refreshes the nested /report page these fields print on.
  revalidatePath(`/work-orders/${workOrderId}`, "layout");
  return ok();
}

/**
 * Where a stamp's QR points. Always the live site, whatever address the app was
 * opened at: the code is burned into the photo, and one that points at a
 * preview or a laptop is dead for good.
 */
const VERIFY_BASE = (process.env.APP_URL || "https://unicloudcrm.netlify.app").replace(/\/$/, "");

/**
 * The shutter was pressed: records when, who, which job and where the phone
 * says it is, and hands back what to print on the photo. The photo itself is
 * never sent here, only the fingerprint of what the lens saw.
 *
 * Written with the service-role key because nobody signed in may write
 * photo_stamps (migration 0074). The time is the database's. The place is the
 * phone's word, so only its shape is checked here; /v/<code> shows how far it
 * is from the site.
 */
export async function issuePhotoStamp(
  workOrderId: string,
  at: { lat: number; lng: number; accuracyM: number } | null,
  deviceAt: string,
  picture: PictureCells
): Promise<{ ok: true; stamp: StampInfo } | { ok: false; error: string }> {
  const ctx = await getSessionContext();
  const denied = await assertMayWork(ctx, workOrderId);
  if (denied) return { ok: false, error: denied };
  if (
    at &&
    !(Math.abs(at.lat) <= 90 && Math.abs(at.lng) <= 180 && at.accuracyM >= 0 && at.accuracyM < 1e7)
  ) {
    return { ok: false, error: "พิกัดจากมือถือไม่ถูกต้อง" };
  }
  if (!validPicture(picture)) return { ok: false, error: "อ่านภาพจากกล้องไม่ได้" };

  const [woRes, techRes] = await Promise.all([
    ctx.supabase
      .from("work_orders")
      .select("number, report_no, title, site_map_url, sites(name, map_url)")
      .eq("id", workOrderId)
      .eq("org_id", ctx.org.id)
      .maybeSingle(),
    ctx.supabase
      .from("technicians")
      .select("name")
      .eq("org_id", ctx.org.id)
      .eq("user_id", ctx.userId)
      .maybeSingle(),
  ]);
  if (woRes.error) return { ok: false, error: woRes.error.message };
  const wo = woRes.data as unknown as {
    number: number | null;
    report_no: string | null;
    title: string;
    site_map_url: string | null;
    sites: { name: string; map_url: string | null } | null;
  } | null;
  if (!wo) return { ok: false, error: "ไม่พบใบสั่งงาน" };

  const device = new Date(deviceAt);
  const site = coordsFromMapUrl(wo.site_map_url) ?? coordsFromMapUrl(wo.sites?.map_url);
  const code = Array.from(randomBytes(12), (b) => CODE_ALPHABET[b & 31]).join("");

  const { data, error } = await createAdminClient()
    .from("photo_stamps")
    .insert({
      org_id: ctx.org.id,
      code,
      work_order_id: workOrderId,
      job_code: woCode(wo),
      site_name: wo.sites?.name ?? wo.title,
      taken_by: ctx.userId,
      taken_by_name: techRes.data?.name || ctx.profile?.full_name || ctx.email || "ไม่ทราบชื่อ",
      device_at: Number.isNaN(device.getTime()) ? null : device.toISOString(),
      lat: at?.lat ?? null,
      lng: at?.lng ?? null,
      accuracy_m: at?.accuracyM ?? null,
      site_lat: site?.lat ?? null,
      site_lng: site?.lng ?? null,
      photo_w: picture.w,
      photo_h: picture.h,
      cells: picture.cells,
    })
    .select("taken_at, taken_by_name, job_code, site_name")
    .single();
  if (error) return { ok: false, error: error.message };

  return {
    ok: true,
    stamp: {
      code,
      url: `${VERIFY_BASE}/v/${code}`,
      takenAt: fmtDateTimeSec(data.taken_at),
      takenBy: data.taken_by_name,
      jobCode: data.job_code,
      siteName: data.site_name,
      lat: at?.lat ?? null,
      lng: at?.lng ?? null,
      accuracyM: at?.accuracyM ?? null,
    },
  };
}

/** The hash of a stamped file belongs to the seconds after its shutter. */
const SEAL_WINDOW_MS = 2 * 60_000;

/**
 * The other half of the fingerprint: the hash of the finished file, which
 * exists only after the code is printed on it. Set once, by whoever took the
 * photo, right after taking it — never replaced, or an edited file could be
 * passed off as the original.
 */
export async function sealPhotoStamp(code: string, sha256: string): Promise<ActionResult> {
  const ctx = await getSessionContext();
  if (!/^[0-9a-f]{64}$/.test(sha256)) return fail("ลายนิ้วมือไฟล์ไม่ถูกต้อง");
  const { data, error } = await createAdminClient()
    .from("photo_stamps")
    .update({ sha256 })
    .eq("code", code)
    .eq("org_id", ctx.org.id)
    .eq("taken_by", ctx.userId)
    .is("sha256", null)
    .gt("taken_at", new Date(Date.now() - SEAL_WINDOW_MS).toISOString())
    .select("id");
  if (error) return fail(error.message);
  return data?.length ? ok() : fail("บันทึกลายนิ้วมือไฟล์ไม่ได้");
}

/**
 * The caption under a site photo.
 *
 * A photograph of a corroded fitting says nothing on its own once the visit is
 * a year old, and the report prints these under each picture — so this is the
 * difference between evidence and a page of pipes.
 */
export async function saveWorkOrderPhotoCaption(
  id: string,
  caption: string,
  workOrderId: string
): Promise<ActionResult> {
  const ctx = await getSessionContext();
  const denied = await assertMayWork(ctx, workOrderId);
  if (denied) return fail(denied);

  // Scoped to the job assertMayWork checked, as with the part delete above.
  const { data: updated, error } = await ctx.supabase
    .from("work_order_photos")
    .update({ caption: caption.trim() || null })
    .eq("id", id)
    .eq("work_order_id", workOrderId)
    .eq("org_id", ctx.org.id)
    .select("id");
  if (error) return fail(error.message);
  if (!updated?.length) return fail("ไม่พบรูปนี้ในใบงานนี้");
  // "layout" also refreshes the nested /report page these fields print on.
  revalidatePath(`/work-orders/${workOrderId}`, "layout");
  return ok();
}

/**
 * The order the site photos are shown and printed in, and the heading each one
 * falls under.
 *
 * Order and heading travel together because on this card they are one gesture:
 * a photo dragged under "รูปหลังทำงาน" both moves and joins. Given as the whole
 * list rather than as a move to be replayed, so two drags in quick succession
 * cannot land out of sequence and leave the page in an order nobody chose.
 */
export async function arrangeWorkOrderPhotos(
  workOrderId: string,
  items: { id: string; section: string }[]
): Promise<ActionResult> {
  const ctx = await getSessionContext();
  const denied = await assertMayWork(ctx, workOrderId);
  if (denied) return fail(denied);

  // One round trip per photo, but all in flight together — a 30-photo job
  // rearranges in one network beat instead of thirty.
  const results = await Promise.all(
    items.map((item, position) =>
      ctx.supabase
        .from("work_order_photos")
        .update({ position, section: item.section.trim() || null })
        .eq("id", item.id)
        .eq("work_order_id", workOrderId)
        .eq("org_id", ctx.org.id)
    )
  );
  const firstErr = results.find((r) => r.error)?.error;
  if (firstErr) return fail(firstErr.message);
  // "layout" also refreshes the nested /report page these fields print on.
  revalidatePath(`/work-orders/${workOrderId}`, "layout");
  return ok();
}

export async function deleteWorkOrderPhoto(
  id: string,
  workOrderId: string
): Promise<ActionResult> {
  const ctx = await getSessionContext();
  const denied = await assertMayWork(ctx, workOrderId);
  if (denied) return fail(denied);
  // Delete the DB row first: if this fails the photo is untouched; an
  // orphaned storage object (row gone, remove fails) is harmless by contrast.
  // The storage path comes from the deleted row — never from the caller, who
  // could otherwise aim it at any object in the bucket.
  const { data: deleted, error } = await ctx.supabase
    .from("work_order_photos")
    .delete()
    .eq("id", id)
    .eq("work_order_id", workOrderId)
    .eq("org_id", ctx.org.id)
    .select("path");
  if (error) return fail(error.message);
  const path = deleted?.[0]?.path;
  if (path) await ctx.supabase.storage.from("wo-photos").remove([path]);
  // "layout" also refreshes the nested /report page these fields print on.
  revalidatePath(`/work-orders/${workOrderId}`, "layout");
  return ok();
}
