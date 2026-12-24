"use server";

import { revalidatePath } from "next/cache";
import { getSessionContext } from "@/lib/data";
import { type ActionResult, ok, fail } from "@/lib/action-result";
import { bangkokDay, bangkokInputToIso } from "@/lib/format";
import {
  MAX_ACTIVITY_DAYS,
  activityDays,
  activityWhen,
  assignableLabel,
  isAssignable,
  isStaffOnly,
} from "@/lib/activity-types";
import { notifyActivity } from "@/lib/push";
import type { ActivityType } from "@/lib/database.types";

export type ActivityInput = {
  id?: string;
  type: ActivityType;
  subject: string;
  body?: string;
  due_date?: string | null;
  /** When it ends. Only a meeting, a course or an exam has one. */
  end_date?: string | null;
  contact_id?: string | null;
  company_id?: string | null;
  deal_id?: string | null;
  /** Who has to attend. Only a meeting, a course or an exam has any. */
  technician_ids?: string[];
};

type Ctx = Awaited<ReturnType<typeof getSessionContext>>;

type Stored = {
  id: string;
  type: ActivityType;
  subject: string;
  body: string | null;
  due_date: string | null;
  end_date: string | null;
  done: boolean;
  activity_technicians: { technician_id: string }[];
};

async function readActivity(ctx: Ctx, id: string): Promise<Stored | null> {
  const { data } = await ctx.supabase
    .from("activities")
    .select("id, type, subject, body, due_date, end_date, done, activity_technicians(technician_id)")
    .eq("id", id)
    .eq("org_id", ctx.org.id)
    .maybeSingle();
  return data as unknown as Stored | null;
}

const crewOf = (a: Stored | null) => (a?.activity_technicians ?? []).map((t) => t.technician_id);
const noticeOf = (a: Stored) => ({
  id: a.id,
  what: assignableLabel(a.type),
  subject: a.subject,
  when: activityWhen(a.due_date, a.end_date),
});
/** Held already, or its last day gone by: nobody needs telling about it any more. */
const over = (a: Stored) => {
  const last = a.end_date ?? a.due_date;
  return a.done || (!!last && bangkokDay(last) < bangkokDay(new Date()));
};

function refresh() {
  revalidatePath("/activities");
  // The dashboard lists upcoming activities.
  revalidatePath("/dashboard");
  revalidatePath("/technicians/calendar");
  revalidatePath("/my-jobs", "layout");
  revalidatePath("/site-duty");
}

export async function saveActivity(input: ActivityInput): Promise<ActionResult> {
  const ctx = await getSessionContext();
  const { supabase, org } = ctx;
  const subject = input.subject?.trim();
  if (!subject) return fail("กรุณากรอกหัวข้อ");

  const type = input.type || "note";
  // A course or an exam has no customer behind it, and a call has nobody to
  // send. Dropping the other kind's fields is what lets a type be changed.
  const staffOnly = isStaffOnly(type);
  const technicianIds = isAssignable(type) ? input.technician_ids : [];
  const start = bangkokInputToIso(input.due_date);
  const end = isAssignable(type) ? bangkokInputToIso(input.end_date) : null;
  if (end) {
    if (!start) return fail("กรุณาเลือกวันเวลาเริ่ม");
    if (end <= start) return fail("เวลาสิ้นสุดต้องอยู่หลังเวลาเริ่ม");
    if (activityDays(start, end).length > MAX_ACTIVITY_DAYS) {
      return fail(`ระยะเวลายาวเกิน ${MAX_ACTIVITY_DAYS} วัน — ตรวจวันที่อีกครั้ง`);
    }
  }
  const before = input.id ? await readActivity(ctx, input.id) : null;

  const payload = {
    org_id: org.id,
    type,
    subject,
    body: input.body?.trim() || null,
    due_date: start,
    end_date: end,
    contact_id: staffOnly ? null : input.contact_id || null,
    company_id: staffOnly ? null : input.company_id || null,
    deal_id: staffOnly ? null : input.deal_id || null,
  };

  let id = input.id;
  if (input.id) {
    const { data: updated, error } = await supabase
      .from("activities")
      .update(payload)
      .eq("id", input.id)
      .eq("org_id", org.id)
      .select("id");
    if (error) return fail(error.message);
    if (!updated?.length) return fail("ไม่พบกิจกรรมนี้ในองค์กรของคุณ");
  } else {
    const { data: created, error } = await supabase
      .from("activities")
      .insert(payload)
      .select("id")
      .single();
    if (error) return fail(error.message);
    id = created.id;
  }

  // The attendee list is sent whole and replaced whole: a name taken off the
  // course has to actually come off it, and a diff of one list against another
  // is more ways to be wrong than a delete and an insert.
  if (id && technicianIds) {
    const wanted = [...new Set(technicianIds.filter(Boolean))];
    const { error: delErr } = await supabase
      .from("activity_technicians")
      .delete()
      .eq("activity_id", id)
      .eq("org_id", org.id);
    if (delErr) return fail(delErr.message);
    if (wanted.length) {
      const { error: insErr } = await supabase.from("activity_technicians").insert(
        wanted.map((technician_id) => ({
          org_id: org.id,
          activity_id: id as string,
          technician_id,
        }))
      );
      if (insErr) return fail(insErr.message);
    }
  }

  const after = await readActivity(ctx, id as string);
  if (after && !over(after)) {
    const was = crewOf(before);
    const now = crewOf(after);
    const changed =
      !!before &&
      (before.type !== after.type ||
        before.subject !== after.subject ||
        before.body !== after.body ||
        before.due_date !== after.due_date ||
        before.end_date !== after.end_date);
    const tell = (kind: "assigned" | "changed" | "released", who: string[], a: Stored) =>
      notifyActivity(org.id, kind, who, noticeOf(a), ctx.userId);
    await Promise.all([
      tell("assigned", now.filter((t) => !was.includes(t)), after),
      // Called what it was when they were on it.
      before ? tell("released", was.filter((t) => !now.includes(t)), before) : null,
      changed ? tell("changed", now.filter((t) => was.includes(t)), after) : null,
    ]);
  }
  refresh();
  return ok();
}

export async function toggleActivity(
  id: string,
  done: boolean
): Promise<ActionResult> {
  const { supabase, org } = await getSessionContext();
  const { error } = await supabase
    .from("activities")
    .update({ done, done_at: done ? new Date().toISOString() : null })
    .eq("id", id)
    .eq("org_id", org.id);
  if (error) return fail(error.message);
  refresh();
  return ok();
}

export async function deleteActivity(id: string): Promise<ActionResult> {
  const ctx = await getSessionContext();
  const { supabase, org } = ctx;
  // Read before it goes: afterwards nothing says who was on it.
  const before = await readActivity(ctx, id);
  const { error } = await supabase
    .from("activities")
    .delete()
    .eq("id", id)
    .eq("org_id", org.id);
  if (error) return fail(error.message);
  if (before && !over(before)) {
    await notifyActivity(org.id, "released", crewOf(before), noticeOf(before), ctx.userId);
  }
  refresh();
  return ok();
}
