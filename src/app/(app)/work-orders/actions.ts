"use server";

import { revalidatePath } from "next/cache";
import { needsQuotation } from "@/lib/case-billing";
import { getSessionContext } from "@/lib/data";
import { type ActionResult, ok, fail } from "@/lib/action-result";
import { canAcceptForTechnician, canApproveJobs, canCreateJobs, isTechnicianOnly } from "@/lib/roles";
import { isOwnStoragePath } from "@/lib/storage-path";
import { bangkokInputToIso } from "@/lib/format";
import { projectEngineerIds } from "@/lib/project-engineers";
import { siteDutyLock } from "@/lib/site-duty";
import { SERVICE_BOARDS } from "@/lib/departments";
import { DECLINABLE_STATUSES, DEFAULT_WO_TYPE, WORK_DONE, WO_JOB_CLASS, seekingTech, woCode } from "./constants";
import { ASSIGNABLE_STATUSES } from "./suggest";
import {
  loadJobSnapshot,
  notifyBilling,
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
  job_classes?: string[];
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
  /** Given to a whole ทีมช่าง: its leader takes the job, the rest are its crew. */
  team_id?: string | null;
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

/**
 * ปฏิเสธงาน means no one has the job. Once a technician is given it, it is
 * waiting for them again: scheduled when it has a time, new when it has none.
 */
function reassigned(status: WorkOrderStatus, technicianId: unknown, start: string | null): WorkOrderStatus {
  if (status !== "declined" || !technicianId) return status;
  return start ? "scheduled" : "new";
}

/**
 * A team as a job is given to it: its leader, and everyone working in it. Read
 * here rather than taken from the form, whose copy may be minutes old.
 */
async function loadTeam(
  supabase: Supabase,
  orgId: string,
  teamId: string
): Promise<{ lead: string; members: string[] } | { error: string }> {
  const [teamRes, techRes] = await Promise.all([
    supabase
      .from("technician_teams")
      .select("name, leader_id")
      .eq("id", teamId)
      .eq("org_id", orgId)
      .maybeSingle(),
    supabase
      .from("technicians")
      .select("id, technician_team_members!inner(team_id)")
      .eq("technician_team_members.team_id", teamId)
      .eq("org_id", orgId)
      .eq("active", true),
  ]);
  if (teamRes.error) return { error: teamRes.error.message };
  if (techRes.error) return { error: techRes.error.message };
  if (!teamRes.data) return { error: "ไม่พบทีมนี้ — อาจถูกลบไปแล้ว" };
  const members = (techRes.data ?? []).map((t) => t.id as string);
  const lead = teamRes.data.leader_id as string | null;
  if (!lead || !members.includes(lead)) {
    return { error: `${teamRes.data.name} ยังไม่มีหัวหน้าทีมที่ใช้งานอยู่ — ตั้งหัวหน้าที่หน้ากองช่างก่อน` };
  }
  return { lead, members };
}

/** Make a job's crew exactly these technicians. Returns an error message or null. */
async function replaceCrew(
  supabase: Supabase,
  orgId: string,
  workOrderId: string,
  keep: string[]
): Promise<string | null> {
  // Drop whoever is no longer on it, then add the rest. Doing it the other
  // way round would briefly empty a job that failed.
  let del = supabase
    .from("work_order_technicians")
    .delete()
    .eq("work_order_id", workOrderId)
    .eq("org_id", orgId);
  if (keep.length) del = del.not("technician_id", "in", `(${keep.join(",")})`);
  const { error: dErr } = await del;
  if (dErr) return dErr.message;
  if (!keep.length) return null;
  const { error } = await supabase.from("work_order_technicians").upsert(
    keep.map((technician_id) => ({ org_id: orgId, work_order_id: workOrderId, technician_id })),
    { onConflict: "work_order_id,technician_id" }
  );
  return error?.message ?? null;
}

export async function saveWorkOrder(input: WorkOrderInput): Promise<ActionResult> {
  const ctx = await getSessionContext();
  const { supabase, org, userId } = ctx;
  if (!ctx.isAdmin && isTechnicianOnly(ctx.appRoles)) return fail(NO_EDIT);
  if (!input.id && !canCreateJobs(ctx.isAdmin, ctx.appRoles)) {
    return fail("Project Manager สร้างใบงานไม่ได้ — ขอตัวช่างที่เมนู มอบหมาย Site-Duty");
  }
  const title = input.title?.trim();
  if (!title) return fail("กรุณากรอกชื่องาน");

  const assetIds = input.asset_ids ?? (input.asset_id ? [input.asset_id] : []);

  const startIso = iso(input.scheduled_start);
  let endIso = iso(input.scheduled_end);
  // Guard against an inverted range slipping through.
  if (startIso && endIso && endIso < startIso) endIso = null;

  // What the job is now, when it is one being edited.
  const { data: existing, error: exErr } = input.id
    ? await supabase
        .from("work_orders")
        .select(
          "status, technician_id, team_id, scheduled_start, scheduled_end, priority, billing, case_id"
        )
        .eq("id", input.id)
        .eq("org_id", org.id)
        .maybeSingle()
    : { data: null, error: null };
  if (exErr) return fail(exErr.message);
  if (input.id && !existing) return fail("ไม่พบใบสั่งงานนี้ในองค์กรของคุณ");

  // Given to a team, the job is its leader's. A job the team already has is
  // left as it is — saving a new description must not hand it to whoever
  // leads the team today, nor put back someone taken off the crew.
  const hadTeam = (existing?.team_id as string | null) ?? null;
  const teamId = input.team_id || null;
  const sameTeam = !!teamId && teamId === hadTeam && !!existing?.technician_id;
  let technicianId = input.technician_id || null;
  let team: { lead: string; members: string[] } | null = null;
  if (sameTeam) technicianId = existing!.technician_id as string;
  else if (teamId) {
    const res = await loadTeam(supabase, org.id, teamId);
    if ("error" in res) return fail(res.error);
    team = res;
    technicianId = res.lead;
  }

  // In the list's order, whichever order they were ticked in.
  const jobClasses = WO_JOB_CLASS.map((j) => j.value as string).filter((v) =>
    input.job_classes?.includes(v)
  );
  const payload: Record<string, unknown> = {
    org_id: org.id,
    title,
    type: input.type || DEFAULT_WO_TYPE,
    status: reassigned(
      closeAs(canApproveJobs(ctx.isAdmin, ctx.appRoles), input.status || "new"),
      technicianId,
      startIso
    ),
    priority: input.priority || "normal",
    job_classes: jobClasses,
    job_class: jobClasses[0] ?? null, // the single column points at the first
    billing: oneOf(input.billing, ["warranty", "contract", "paid"]),
    asset_id: assetIds[0] ?? null, // keep the single column pointing at the first
    board_key: oneOf(input.board_key, SERVICE_BOARDS.map((b) => b.value)),
    site_id: input.site_id || null,
    case_id: input.case_id || null,
    contract_id: input.contract_id || null,
    company_id: input.company_id || null,
    contact_id: input.contact_id || null,
    technician_id: technicianId,
    team_id: teamId,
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
  if (input.id && existing) {
    // completed_at marks the moment the job FINISHED — stamp it only on the
    // transition into completed. Editing a long-finished job's description
    // must not restamp its history (or re-trigger the asset restore).
    payload.status = reassigned(
      closeAs(canApproveJobs(ctx.isAdmin, ctx.appRoles), input.status || "new", existing.status),
      payload.technician_id,
      startIso
    );
    // Closed by the technician (ตรวจสอบ) is when the work finished; signing it
    // off afterwards keeps that stamp rather than restamping it.
    const becameCompleted = isDone(payload.status as string) && !isDone(existing.status);
    if (becameCompleted) payload.completed_at = new Date().toISOString();
    else if (!isDone(payload.status as string) && isDone(existing.status))
      payload.completed_at = null;
    // "Accepted" belongs to the technician it was accepted for. Hand the job to
    // someone else and it is theirs to accept — otherwise it lands on the new
    // technician's phone as already taken, with no รับงาน button, and the
    // dispatcher sees the previous person's acceptance time.
    if ((existing.technician_id ?? null) !== payload.technician_id) {
      payload.accepted_at = null;
      payload.accepted_by = null;
    }

    const crewBefore = await crewOf(supabase, org.id, input.id);
    const crew = await crewForTeam(supabase, org.id, {
      crew: crewBefore,
      status: payload.status as WorkOrderStatus,
      team,
      left: hadTeam && !teamId ? { teamId: hadTeam, lead: existing.technician_id as string | null } : null,
    });
    if ("error" in crew) return fail(crew.error);
    // Site-duty locks a technician's queue. Moved or brought back, the job is
    // asked of everyone being sent; otherwise only of whoever is new to it.
    const moved =
      !sameTime(existing.scheduled_start, startIso) ||
      !sameTime(existing.scheduled_end, endIso) ||
      CLOSED.includes(existing.status as WorkOrderStatus);
    const sent = ["new", "scheduled"].includes(payload.status as string) ? crew.ids : [];
    const asked = CLOSED.includes(payload.status as WorkOrderStatus)
      ? []
      : [
          ...(moved || technicianId !== existing.technician_id ? [technicianId] : []),
          ...sent.filter((t) => moved || !crewBefore.includes(t)),
        ];
    const locked = await siteDutyLock(supabase, org.id, asked, startIso, endIso);
    if (locked) return fail(locked);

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
    // Only when this save is what made it so: fixing a typo on an old charged
    // job must not send its long-closed case back to Accounting.
    if (
      payload.case_id !== existing.case_id ||
      payload.status !== existing.status ||
      payload.billing !== existing.billing
    ) {
      const bErr = await billClosedCase(supabase, org.id, input.id, userId);
      if (bErr) return fail("บันทึกงานแล้ว แต่ปรับสถานะเคสไม่สำเร็จ: " + bErr);
    }
    if (crew.ids !== crewBefore) {
      const wErr = await replaceCrew(supabase, org.id, input.id, crew.ids);
      if (wErr) return fail("บันทึกงานแล้ว แต่ปรับรายชื่อช่างไม่สำเร็จ: " + wErr);
    }
    const notices = saveNotices(
      existing,
      {
        status: payload.status as WorkOrderStatus,
        technician_id: technicianId,
        scheduled_start: startIso,
        priority: payload.priority as string,
      },
      crewBefore,
      crew.ids
    );
    if (notices.length) {
      await notifyJob(org.id, notices, await loadJobSnapshot(org.id, input.id), userId);
    }
    revalidatePath(`/work-orders/${input.id}`, "layout");
    revalidatePath("/my-jobs");
  } else {
    if (isDone(payload.status as string)) payload.completed_at = new Date().toISOString();
    if (!CLOSED.includes(payload.status as WorkOrderStatus)) {
      const locked = await siteDutyLock(
        supabase,
        org.id,
        [technicianId, ...(team?.members ?? [])],
        startIso,
        endIso
      );
      if (locked) return fail(locked);
    }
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
    if (team) {
      const wErr = await replaceCrew(supabase, org.id, data.id, team.members);
      if (wErr) return fail("สร้างใบสั่งงานแล้ว แต่ใส่ชื่อลูกทีมไม่สำเร็จ: " + wErr);
    }
    const cErr = await startCase(supabase, org.id, payload, true);
    if (cErr) return fail("สร้างใบสั่งงานแล้ว แต่ปรับสถานะเคสไม่สำเร็จ: " + cErr);
    if (payload.status === "completed") {
      const rcErr = await reviewCase(supabase, org.id, data.id);
      if (rcErr) return fail("สร้างใบสั่งงานแล้ว แต่ปรับสถานะเคสไม่สำเร็จ: " + rcErr);
      const bErr = await billClosedCase(supabase, org.id, data.id, userId);
      if (bErr) return fail("สร้างใบสั่งงานแล้ว แต่ปรับสถานะเคสไม่สำเร็จ: " + bErr);
    }
    if (technicianId && !CLOSED.includes(payload.status as WorkOrderStatus)) {
      await notifyJob(
        org.id,
        [
          { kind: "assigned", technicianId },
          ...helpersOf(team?.members ?? [], [technicianId]).map(
            (t): JobNotice => ({ kind: "assigned", technicianId: t, helper: true })
          ),
        ],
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

/**
 * Give a waiting job to one technician, from the แนะนำช่าง list. The job form's
 * rules (saveWorkOrder) for that one change, and nothing else on the job moves:
 * a declined job waits again, รับงาน starts over, a job taken off a team loses
 * that team's crew, and everyone it concerns is told.
 *
 * `expected` is who had the job when the list was opened: if someone has given
 * it out since, theirs stands.
 */
export async function assignTechnician(
  id: string,
  technicianId: string,
  expected: string | null
): Promise<ActionResult> {
  const ctx = await getSessionContext();
  const { supabase, org, userId } = ctx;
  if (!ctx.isAdmin && isTechnicianOnly(ctx.appRoles)) return fail(NO_EDIT);
  const CHANGED = "มีคนเปลี่ยนใบงานนี้ไปแล้ว — ปิดหน้าต่างนี้แล้วดูใบงานล่าสุดก่อน";

  const [woRes, techRes, engineers, crewBefore] = await Promise.all([
    supabase
      .from("work_orders")
      .select("status, technician_id, team_id, scheduled_start, scheduled_end, priority, case_id")
      .eq("id", id)
      .eq("org_id", org.id)
      .maybeSingle(),
    supabase
      .from("technicians")
      .select("id, active")
      .eq("id", technicianId)
      .eq("org_id", org.id)
      .maybeSingle(),
    projectEngineerIds(supabase, org.id),
    crewOf(supabase, org.id, id),
  ]);
  if (woRes.error) return fail(woRes.error.message);
  if (techRes.error) return fail(techRes.error.message);
  const before = woRes.data;
  if (!before) return fail("ไม่พบใบสั่งงานนี้ในองค์กรของคุณ");
  if (!techRes.data?.active || engineers.has(technicianId)) return fail("ช่างคนนี้รับงานบริการไม่ได้ — เลือกคนอื่น");
  if (!ASSIGNABLE_STATUSES.includes(before.status as WorkOrderStatus)) {
    return fail("งานนี้เริ่มไปแล้วหรือปิดแล้ว — เปลี่ยนช่างได้ที่ปุ่ม แก้ไข");
  }
  const lead = (before.technician_id as string | null) ?? null;
  if (lead === technicianId) return ok(id);
  if (lead !== expected) return fail(CHANGED);

  const start = before.scheduled_start as string | null;
  const locked = await siteDutyLock(supabase, org.id, [technicianId], start, before.scheduled_end as string | null);
  if (locked) return fail(locked);

  const status = reassigned(before.status as WorkOrderStatus, technicianId, start);
  const crew = await crewForTeam(supabase, org.id, {
    crew: crewBefore,
    status,
    team: null,
    left: before.team_id ? { teamId: before.team_id as string, lead } : null,
  });
  if ("error" in crew) return fail(crew.error);

  // Only while it is still as it was read: a technician may be starting or
  // turning it down this very moment.
  let update = supabase
    .from("work_orders")
    .update({ technician_id: technicianId, team_id: null, status, accepted_at: null, accepted_by: null })
    .eq("id", id)
    .eq("org_id", org.id)
    .eq("status", before.status);
  update = lead ? update.eq("technician_id", lead) : update.is("technician_id", null);
  const { data: saved, error } = await update.select("id");
  if (error) return fail(error.message);
  if (!saved?.length) return fail(CHANGED);

  revalidatePath(`/work-orders/${id}`, "layout");
  revalidatePath("/my-jobs");
  revalidatePath("/work-orders");
  revalidatePath("/service-board");

  const cErr = await startCase(supabase, org.id, { case_id: before.case_id, status });
  if (cErr) return fail("มอบหมายงานแล้ว แต่ปรับสถานะเคสไม่สำเร็จ: " + cErr);
  if (crew.ids !== crewBefore) {
    const wErr = await replaceCrew(supabase, org.id, id, crew.ids);
    if (wErr) return fail("มอบหมายงานแล้ว แต่ปรับรายชื่อช่างไม่สำเร็จ: " + wErr);
  }
  const notices = saveNotices(
    before,
    { status, technician_id: technicianId, scheduled_start: start, priority: before.priority as string },
    crewBefore,
    crew.ids
  );
  if (notices.length) await notifyJob(org.id, notices, await loadJobSnapshot(org.id, id), userId);
  return ok(id);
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

/**
 * A case already ปิดแล้ว when a job on it is signed off with มีค่าซ่อม moves to
 * วางบิล, and Accounting is told — or to ทำใบเสนอราคา first, when it needs a
 * quotation and has none. Closing a case checks its jobs for a charge
 * (nextStatus in cases/actions); this covers the other order, a case opened as
 * closed and its job raised, finished or marked with the charge afterwards.
 * Callers run it only when the job has just changed, so cases closed before
 * there was a วางบิล stay as they are.
 * Returns an error message or null.
 */
async function billClosedCase(
  supabase: Supabase,
  orgId: string,
  workOrderId: string,
  userId: string
): Promise<string | null> {
  const { data: wo, error: wErr } = await supabase
    .from("work_orders")
    .select("case_id, status, billing")
    .eq("id", workOrderId)
    .eq("org_id", orgId)
    .maybeSingle();
  if (wErr) return wErr.message;
  if (!wo?.case_id || wo.status !== "completed" || wo.billing !== "paid") return null;
  const quote = await needsQuotation(supabase, orgId, wo.case_id as string);
  if ("error" in quote) return quote.error;
  const { data, error } = await supabase
    .from("cases")
    .update({ status: quote.needed ? "quoting" : "billing" })
    .eq("id", wo.case_id)
    .eq("org_id", orgId)
    .eq("status", "closed")
    .select("id");
  if (error) return error.message;
  if (data?.length) {
    if (!quote.needed) await notifyBilling(orgId, wo.case_id as string, userId);
    revalidatePath("/cases", "layout");
  }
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
 * A job's crew once the form has given it to a team, or taken it off one.
 * Returns the very same list when neither happened.
 *
 * Before the work starts the crew is who is being sent: the team replaces it,
 * and a job taken off a team loses that team's people but keeps anyone added
 * by hand. After that it is the record of who came, printed on the report, so
 * a team is only ever added to it and nobody is taken off.
 */
async function crewForTeam(
  supabase: Supabase,
  orgId: string,
  job: {
    crew: string[];
    status: WorkOrderStatus;
    team: { members: string[] } | null;
    left: { teamId: string; lead: string | null } | null;
  }
): Promise<{ ids: string[] } | { error: string }> {
  const waiting = ["new", "scheduled", "declined"].includes(job.status);
  if (job.team) {
    return { ids: waiting ? job.team.members : [...new Set([...job.crew, ...job.team.members])] };
  }
  if (!job.left || !waiting) return { ids: job.crew };
  const { data, error } = await supabase
    .from("technician_team_members")
    .select("technician_id")
    .eq("team_id", job.left.teamId)
    .eq("org_id", orgId);
  if (error) return { error: error.message };
  const gone = new Set([job.left.lead, ...(data ?? []).map((t) => t.technician_id as string)]);
  return { ids: job.crew.filter((t) => !gone.has(t)) };
}

/**
 * Everything one save of the form tells people: the job's own changes, then
 * who joined or left its crew. One notice each, the first that applies.
 */
function saveNotices(
  before: JobState,
  after: JobState,
  crewBefore: string[],
  crewAfter: string[]
): JobNotice[] {
  const lead = after.technician_id ?? null;
  // Nobody leads a job that was turned down, but those sent with the leader
  // still need to hear that they are off it.
  const status = after.status === "declined" ? "new" : (after.status as WorkOrderStatus);
  const stays = (t: string | null) => !!t && t !== lead && crewAfter.includes(t);
  const out: JobNotice[] = [];
  const told = new Set<string | null>();
  for (const n of [
    ...editNotices(before, after, crewBefore.filter((t) => crewAfter.includes(t))),
    ...crewNotices(status, lead, crewBefore, crewAfter),
  ]) {
    if (told.has(n.technicianId)) continue;
    told.add(n.technicianId);
    // No longer the lead but still going, as one of the team.
    if (n.kind === "removed" && crewBefore !== crewAfter && stays(n.technicianId)) {
      out.push({ kind: "assigned", technicianId: n.technicianId, helper: true });
    } else out.push(n);
  }
  return out;
}

/**
 * What the technicians on a job are told when the job form saves it. One
 * notice each: given a job at a new time, the new technician hears only that
 * the job is theirs (with its time). Saving a job as completed tells nobody.
 *
 * The crew hears what concerns the whole job (moved, called off, brought
 * back), not a change of lead. `crew` is whoever is on it before and after;
 * those who join or leave with a team are told by crewNotices.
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

/**
 * The assigned technician acknowledges the job ("กดรับงาน"), or an admin or
 * dispatcher does it for them. accepted_by, and created_by on the technician's
 * record, hold whoever pressed, so an acceptance made for them says by whom.
 */
export async function acceptWorkOrder(id: string): Promise<ActionResult> {
  const ctx = await getSessionContext();
  const { supabase, org, userId } = ctx;

  // Both lookups need only the session — run them together.
  const [techId, woRes] = await Promise.all([
    myTechnicianId(ctx),
    supabase
      .from("work_orders")
      .select("technician_id, accepted_at, status, scheduled_start")
      .eq("id", id)
      .eq("org_id", org.id)
      .maybeSingle(),
  ]);
  if (woRes.error) return fail(woRes.error.message);
  const wo = woRes.data;
  if (!wo) return fail("ไม่พบใบสั่งงาน");
  const assignee = wo.technician_id as string | null;
  const forThem = !techId || assignee !== techId;
  if (forThem) {
    if (!canAcceptForTechnician(ctx.isAdmin, ctx.appRoles)) return fail(NOT_YOURS);
    if (!assignee) return fail("ใบสั่งงานนี้ยังไม่ได้มอบหมายช่าง");
  }
  if (wo.accepted_at) return ok(id); // already accepted, nothing to do
  if (forThem && !seekingTech({ status: wo.status as string, accepted_at: null })) {
    return fail("งานนี้เริ่มไปแล้วหรือปิดแล้ว ไม่ต้องกดรับงาน");
  }

  // A job still ใหม่ that has a time is, once accepted, booked: นัดหมายแล้ว.
  // One with no time stays ใหม่ until someone gives it one.
  const booked = wo.status === "new" && wo.scheduled_start ? { status: "scheduled" as const } : {};
  // Only while it is still this technician's and unanswered: handed to someone
  // else in the meantime, it is not accepted for the wrong person.
  const { data: taken, error } = await supabase
    .from("work_orders")
    .update({ accepted_at: new Date().toISOString(), accepted_by: userId, ...booked })
    .eq("id", id)
    .eq("org_id", org.id)
    .eq("technician_id", assignee as string)
    .is("accepted_at", null)
    .select("id");
  if (error) return fail(error.message);
  if (!taken?.length) return fail("ใบสั่งงานนี้เพิ่งมีการเปลี่ยนแปลง — โหลดหน้าใหม่แล้วลองอีกครั้ง");
  // The answer goes on the assignee's record, whoever pressed.
  await recordResponse(ctx, id, assignee as string, "accepted", null);
  revalidatePath("/my-jobs");
  revalidatePath("/work-orders");
  revalidatePath(`/work-orders/${id}`);
  revalidatePath("/service-board");
  revalidatePath(`/technicians/${assignee}`);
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

const DECLINE_TOO_LATE = "งานนี้เริ่มไปแล้วหรือปิดแล้ว ตั้งเป็นปฏิเสธงานไม่ได้ — เปลี่ยนช่างได้ที่ปุ่ม แก้ไข";

/**
 * The assigned technician turns the job down ("ปฏิเสธ"), saying why, or the
 * office records it for them by setting the job to ปฏิเสธงาน. It comes
 * off them — no technician, no acceptance — so it reads as waiting for one
 * again, and whoever raised it is told. Only before work starts: a job under
 * way or finished is not declined, it is handed over or reopened. The answer
 * goes on the technician's record; created_by there says who pressed.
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
  const assignee = wo.technician_id as string | null;
  const forThem = !techId || assignee !== techId;
  // Whoever may set the job's status may record it; a technician, only their own.
  if (forThem && !ctx.isAdmin && isTechnicianOnly(ctx.appRoles)) return fail(NOT_YOURS);
  if (!assignee) return fail("ใบสั่งงานนี้ยังไม่ได้มอบหมายช่าง");
  if (!DECLINABLE_STATUSES.includes(wo.status as string)) {
    return fail(
      forThem ? DECLINE_TOO_LATE : "งานนี้เริ่มไปแล้วหรือปิดแล้ว ปฏิเสธไม่ได้ — แจ้งผู้จ่ายงานแทน"
    );
  }

  // Read before the change: afterwards the job no longer names them.
  const job = await loadJobSnapshot(org.id, id);
  // Only while it is still theirs and not started: given to someone else in the
  // meantime, it is not taken off the wrong person.
  const { data: taken, error } = await supabase
    .from("work_orders")
    .update({ technician_id: null, accepted_at: null, accepted_by: null, status: "declined" })
    .eq("id", id)
    .eq("org_id", org.id)
    .eq("technician_id", assignee)
    .eq("status", wo.status)
    .select("id");
  if (error) return fail(error.message);
  if (!taken?.length) return fail("ใบสั่งงานนี้เพิ่งมีการเปลี่ยนแปลง — โหลดหน้าใหม่แล้วลองอีกครั้ง");
  // The job no longer remembers them; their record does.
  const rErr = await recordResponse(ctx, id, assignee, "declined", why);
  if (rErr) return fail("ปฏิเสธงานแล้ว แต่บันทึกประวัติไม่สำเร็จ: " + rErr);

  const { data: tech } = await supabase
    .from("technicians")
    .select("name, nickname")
    .eq("id", assignee)
    .maybeSingle();
  await notifyDeclined(
    org.id,
    job,
    (wo.owner_id as string | null) ?? null,
    (tech?.nickname as string) || (tech?.name as string) || "ช่าง",
    why,
    userId
  );

  revalidatePath("/my-jobs");
  revalidatePath("/work-orders");
  revalidatePath(`/work-orders/${id}`, "layout");
  revalidatePath("/service-board");
  revalidatePath(`/technicians/${assignee}`);
  return ok(id);
}

/**
 * `stampStart`: the technician pressed เริ่มงาน on site, so now is also when
 * the work started. Left off by the job page's dropdown, which the office uses
 * from its desk. A time already written down is never replaced.
 */
export async function updateWorkOrderStatus(
  id: string,
  asked: WorkOrderStatus,
  { stampStart = false }: { stampStart?: boolean } = {}
): Promise<ActionResult> {
  const ctx = await getSessionContext();
  const { supabase, org } = ctx;

  const denied = await assertMayWork(ctx, id);
  if (denied) return fail(denied);

  /**
   * A job is not finished until the customer has put their name to it, and the
   * time work started is written down. Enforced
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
    .select("status, technician_id, completed_at, started_at, finished_at")
    .eq("id", id)
    .eq("org_id", org.id)
    .maybeSingle();

  // Turning a job down is an answer with a reason, kept on the technician's
  // record (declineWorkOrder). Set here it would say neither who nor why.
  if (asked === "declined" && before?.technician_id && before.status !== "declined") {
    return fail(
      DECLINABLE_STATUSES.includes(before.status as string)
        ? "ต้องระบุเหตุผลที่ช่างปฏิเสธงาน — โหลดหน้าใหม่แล้วเลือกปฏิเสธงานอีกครั้ง"
        : DECLINE_TOO_LATE
    );
  }

  // ปิดงาน by a technician waits at ตรวจสอบ for an admin to sign it off.
  const status = closeAs(canApproveJobs(ctx.isAdmin, ctx.appRoles), asked, before?.status as string | null);
  if (asked === "completed" && status === "review" && before?.status === "review") {
    return fail("งานนี้รอตรวจสอบ — เฉพาะแอดมินหรือผู้จ่ายงานเปลี่ยนเป็นเสร็จสิ้นได้");
  }

  if (isDone(status) && !isDone(before?.status as string | null)) {
    const { data: wo } = await supabase
      .from("work_orders")
      .select("signature_path, started_at")
      .eq("id", id)
      .eq("org_id", org.id)
      .maybeSingle();
    if (!wo?.signature_path) {
      return fail("ยังไม่มีลายเซ็นลูกค้า — ขอลายเซ็นก่อนจึงจะปิดงานได้");
    }
    // The start on site is what stops a Shell case's SLA clock (see slaStop).
    if (!wo.started_at) {
      return fail(
        "ยังไม่มีเวลาเริ่มงาน — เปิดใบงาน กรอกเวลาเริ่มงานในช่อง “เวลาและระยะทาง” แล้วกดบันทึก จึงจะปิดงานได้"
      );
    }
  }

  // The work finished when the technician closed it; an admin signing it off
  // afterwards keeps that time.
  const finishing = isDone(status) && !isDone(before?.status as string | null);
  // Not over a finish time already entered: the start would come after it.
  const starting =
    stampStart && status === "in_progress" && !!before && !before.started_at && !before.finished_at;
  const { error } = await supabase
    .from("work_orders")
    .update({
      status,
      ...(starting ? { started_at: new Date().toISOString() } : {}),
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
    const bErr = await billClosedCase(supabase, org.id, id, ctx.userId);
    if (bErr) return fail("เปลี่ยนสถานะงานแล้ว แต่ปรับสถานะเคสไม่สำเร็จ: " + bErr);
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
        .select("status, technician_id, scheduled_start, scheduled_end")
        .eq("id", workOrderId)
        .eq("org_id", ctx.org.id)
        .maybeSingle(),
    ]);
    // Until work starts the crew is who is being sent, and someone on
    // site-duty cannot be; after that it is the record of who came.
    if (["new", "scheduled"].includes(job?.status as string)) {
      const locked = await siteDutyLock(
        ctx.supabase,
        ctx.org.id,
        keep.filter((t) => !crewBefore.includes(t)),
        job?.scheduled_start as string | null,
        job?.scheduled_end as string | null
      );
      if (locked) return fail(locked);
    }
    const wErr = await replaceCrew(ctx.supabase, ctx.org.id, workOrderId, keep);
    if (wErr) return fail(wErr);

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

  // The card sends the charge on every save; only a newly marked one counts.
  let newlyCharged = false;
  if (update.billing === "paid") {
    const { data: before, error: bfErr } = await ctx.supabase
      .from("work_orders")
      .select("billing")
      .eq("id", workOrderId)
      .eq("org_id", ctx.org.id)
      .maybeSingle();
    if (bfErr) return fail(bfErr.message);
    newlyCharged = before?.billing !== "paid";
  }

  const { error } = await ctx.supabase
    .from("work_orders")
    .update(update)
    .eq("id", workOrderId)
    .eq("org_id", ctx.org.id);
  if (error) return fail(error.message);
  if (newlyCharged) {
    const bErr = await billClosedCase(ctx.supabase, ctx.org.id, workOrderId, ctx.userId);
    if (bErr) return fail("บันทึกแล้ว แต่ปรับสถานะเคสไม่สำเร็จ: " + bErr);
  }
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
 * Turns a site photo a quarter clockwise, as it is shown and printed. Only the
 * number is kept; the file stays as it was taken.
 */
export async function rotateWorkOrderPhoto(
  id: string,
  rotation: number,
  workOrderId: string
): Promise<ActionResult> {
  const ctx = await getSessionContext();
  const denied = await assertMayWork(ctx, workOrderId);
  if (denied) return fail(denied);
  const turns = ((Math.round(rotation) % 4) + 4) % 4;
  const { data: updated, error } = await ctx.supabase
    .from("work_order_photos")
    .update({ rotation: turns })
    .eq("id", id)
    .eq("work_order_id", workOrderId)
    .eq("org_id", ctx.org.id)
    .select("id");
  if (error) return fail(error.message);
  if (!updated?.length) return fail("ไม่พบรูปนี้ในใบงานนี้");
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
