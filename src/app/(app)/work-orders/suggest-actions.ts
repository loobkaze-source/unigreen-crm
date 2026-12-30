"use server";

import { getSessionContext } from "@/lib/data";
import { ASSIGNABLE_TYPES, activityWhen, assignableLabel } from "@/lib/activity-types";
import type { WorkOrderStatus, WorkOrderType } from "@/lib/database.types";
import { bangkokDay, fmtTime } from "@/lib/format";
import { projectEngineerIds } from "@/lib/project-engineers";
import { isTechnicianOnly } from "@/lib/roles";
import { dutyRange, siteDutyLabel } from "@/lib/site-duty";
import { regionOf, siteProvince } from "@/lib/thai-region";
import { woCode } from "./constants";
import { ASSIGNABLE_STATUSES, type Days, type SuggestData } from "./suggest";

/** A to-one embed comes back as an object; the generated types say array. */
const one = <T,>(v: unknown): T | null => ((Array.isArray(v) ? v[0] : v) as T | undefined) ?? null;

/** First and last Bangkok day; an end before the start is a mistyped one. */
const daysOf = (start: string, end: string | null): Days => {
  const from = bangkokDay(start);
  const to = end ? bangkokDay(end) : from;
  return { from, to: to > from ? to : from };
};

/** "09:00–12:00" on a single day, both dates when it runs over several. */
const timeOf = (start: string, end: string | null) => {
  const days = daysOf(start, end);
  if (days.to > days.from) return activityWhen(start, end);
  const at = fmtTime(start);
  if (!end) return at === "00:00" ? "ทั้งวัน" : at;
  return end > start ? `${at}–${fmtTime(end)}` : at;
};

/**
 * Everything the แนะนำช่าง dialog ranks from (suggest.ts), from today on, so
 * that looking at another day asks nothing more of the server. It reads
 * everyone's bookings, so it is not for a technician. A read that fails is an
 * error and not an empty list: missing bookings would show busy people as free.
 */
export async function loadSuggestions(
  workOrderId: string
): Promise<{ ok: true; data: SuggestData } | { ok: false; error: string }> {
  const { supabase, org, isAdmin, appRoles } = await getSessionContext();
  if (!isAdmin && isTechnicianOnly(appRoles)) return { ok: false, error: "ช่างไม่มีสิทธิ์มอบหมายงาน" };

  const jobRes = await supabase
    .from("work_orders")
    .select(
      "id, type, status, technician_id, scheduled_start, scheduled_end, site_address, sites(name, address, notes)"
    )
    .eq("id", workOrderId)
    .eq("org_id", org.id)
    .maybeSingle();
  if (jobRes.error) return { ok: false, error: jobRes.error.message };
  const job = jobRes.data;
  if (!job) return { ok: false, error: "ไม่พบใบสั่งงานนี้ในองค์กรของคุณ" };
  if (!ASSIGNABLE_STATUSES.includes(job.status as WorkOrderStatus)) {
    return { ok: false, error: "งานนี้เริ่มไปแล้วหรือปิดแล้ว — เปลี่ยนช่างได้ที่ปุ่ม แก้ไข" };
  }

  const today = bangkokDay(new Date());
  const jobDays = job.scheduled_start
    ? daysOf(job.scheduled_start as string, job.scheduled_end as string | null)
    : null;
  // The save is held against the appointment's own days, gone by or not.
  const since = jobDays && jobDays.from < today ? jobDays.from : today;

  const [techRes, doneRes, openRes, actRes, offRes, dutyRes, answerRes, standbyRes, engineers] = await Promise.all([
    supabase
      .from("technicians")
      .select("id, name, nickname, color, skills, certifications, zones")
      .eq("org_id", org.id)
      .eq("active", true)
      .order("name"),
    supabase
      .from("technicians")
      .select("id, done:work_orders!work_orders_technician_id_fkey(count)")
      .eq("org_id", org.id)
      .eq("active", true)
      .eq("done.type", job.type)
      .in("done.status", ["review", "completed"]),
    supabase
      .from("work_orders")
      .select(
        "id, number, report_no, title, technician_id, scheduled_start, scheduled_end, sites(name), work_order_technicians(technician_id)"
      )
      .eq("org_id", org.id)
      .in("status", ["new", "scheduled", "in_progress", "on_hold"])
      .neq("id", workOrderId)
      // Soonest first: past the cap it is next year's contract rounds that go.
      .order("scheduled_start", { ascending: true, nullsFirst: true })
      .limit(1000),
    supabase
      .from("activities")
      .select("type, subject, due_date, end_date, activity_technicians(technician_id)")
      .eq("org_id", org.id)
      .in("type", ASSIGNABLE_TYPES)
      .eq("done", false)
      .not("due_date", "is", null)
      .order("due_date", { ascending: false })
      .limit(1000),
    supabase
      .from("technician_days_off")
      .select("technician_id, start_date, end_date, title")
      .eq("org_id", org.id)
      .gte("end_date", today)
      .order("start_date")
      .limit(1000),
    supabase
      .from("site_duty_technicians")
      .select("technician_id, start_date, end_date, site_duties(project_code, sites(name))")
      .eq("org_id", org.id)
      .gte("end_date", since)
      .limit(1000),
    supabase
      .from("work_order_responses")
      .select("technician_id, response")
      .eq("org_id", org.id)
      .eq("work_order_id", workOrderId)
      .order("created_at", { ascending: false }),
    supabase
      .from("technician_standby")
      .select("technician_id, start_date, end_date")
      .eq("org_id", org.id)
      .gte("end_date", today)
      .order("start_date")
      .limit(1000),
    projectEngineerIds(supabase, org.id),
  ]);
  for (const r of [techRes, openRes, actRes, offRes, dutyRes, answerRes]) {
    if (r.error) return { ok: false, error: r.error.message };
  }
  // Only a word beside the name, so the list opens without it.
  if (standbyRes.error) console.error("[work-orders/suggest] stand by:", standbyRes.error.message);
  // Experience only orders the list, so the list opens without it.
  if (doneRes.error) console.error("[work-orders/suggest] jobs done:", doneRes.error.message);
  const done = new Map(
    (doneRes.data ?? []).map((t) => [t.id as string, one<{ count: number }>(t.done)?.count ?? 0])
  );

  // Their last answer is the one that counts: someone may have taken it after all.
  const answers = new Map<string, string>();
  for (const r of answerRes.data ?? []) {
    const who = r.technician_id as string;
    if (!answers.has(who)) answers.set(who, r.response as string);
  }

  const site = one<{ name: string; address: string | null; notes: string | null }>(job.sites);
  const region =
    regionOf(siteProvince({ address: job.site_address as string | null })) ??
    (site && regionOf(siteProvince(site)));
  const off = (offRes.data ?? []).map((d) => ({
    technicianId: d.technician_id as string | null,
    days: { from: d.start_date as string, to: d.end_date as string },
    title: (d.title as string | null) ?? "",
  }));

  return {
    ok: true,
    data: {
      job: {
        type: job.type as WorkOrderType,
        days: jobDays,
        region,
        technicianId: job.technician_id as string | null,
      },
      today,
      technicians: (techRes.data ?? [])
        .filter((t) => !engineers.has(t.id as string))
        .map((t) => ({
          id: t.id as string,
          name: t.name as string,
          nickname: t.nickname as string | null,
          color: t.color as string | null,
          skills: (t.skills as string[] | null) ?? [],
          certs: (t.certifications as string[] | null) ?? [],
          zones: (t.zones as string[] | null) ?? [],
          done: done.get(t.id as string) ?? 0,
        })),
      jobs: (openRes.data ?? [])
        .map((w) => {
          const start = w.scheduled_start as string | null;
          const end = w.scheduled_end as string | null;
          const where =
            one<{ name: string }>(w.sites)?.name ||
            `${woCode(w as { number: number | null; report_no: string | null })} ${w.title}`;
          return {
            people: [
              w.technician_id as string | null,
              ...((w.work_order_technicians ?? []) as { technician_id: string }[]).map((c) => c.technician_id),
            ].filter((t): t is string => !!t),
            days: start ? daysOf(start, end) : null,
            label: start ? `${timeOf(start, end)} ${where}` : where,
          };
        })
        // The rounds of a contract are raised a year ahead, with nobody on them.
        .filter((j) => j.people.length),
      away: [
        ...off.flatMap((d) =>
          d.technicianId
            ? [{ technicianId: d.technicianId, days: d.days, label: d.title.startsWith("ลา") ? d.title : ["ลา", d.title].filter(Boolean).join(" · ") }]
            : []
        ),
        ...(actRes.data ?? []).flatMap((a) => {
          const start = a.due_date as string;
          const end = a.end_date as string | null;
          return ((a.activity_technicians ?? []) as { technician_id: string }[]).map((p) => ({
            technicianId: p.technician_id,
            days: daysOf(start, end),
            label: `${assignableLabel(a.type)} ${timeOf(start, end)} ${a.subject}`,
          }));
        }),
      ],
      duties: (dutyRes.data ?? []).map((d) => ({
        technicianId: d.technician_id as string,
        days: { from: d.start_date as string, to: d.end_date as string },
        label: `${siteDutyLabel(one<{ project_code: unknown; sites?: unknown }>(d.site_duties) ?? { project_code: "" })} (${dutyRange(d.start_date as string, d.end_date as string)})`,
      })),
      standby: (standbyRes.data ?? []).map((s) => ({
        technicianId: s.technician_id as string,
        days: { from: s.start_date as string, to: s.end_date as string },
      })),
      holidays: off
        .filter((d) => !d.technicianId)
        .map((d) => ({ days: d.days, label: d.title || "วันหยุดบริษัท" })),
      declined: [...answers].filter(([, response]) => response === "declined").map(([who]) => who),
    },
  };
}
