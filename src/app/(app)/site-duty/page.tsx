import { redirect } from "next/navigation";
import { fetchAll, rows } from "@/lib/data";
import { ASSIGNABLE_TYPES, assignableLabel } from "@/lib/activity-types";
import { bangkokDay } from "@/lib/format";
import { requireFullAccess } from "@/lib/page-access";
import { canAssignSiteDuty } from "@/lib/roles";
import { woCode } from "../work-orders/constants";
import { SiteDutyView, type Busy, type Duty, type SiteOption } from "./site-duty-view";

type JobRow = {
  id: string;
  number: number | null;
  report_no: string | null;
  title: string;
  technician_id: string | null;
  scheduled_start: string;
  scheduled_end: string | null;
  work_order_technicians: { technician_id: string }[];
};
type DutyRow = Omit<Duty, "stays" | "by"> & {
  profiles: { full_name: string | null } | null;
  site_duty_technicians: Duty["stays"];
};

/** มอบหมาย Site-Duty — a Project Manager takes technicians for a project site. */
export default async function SiteDutyPage() {
  const { supabase, org, isAdmin, appRoles } = await requireFullAccess();
  if (!canAssignSiteDuty(isAdmin, appRoles)) redirect("/dashboard");

  const today = bangkokDay(new Date());
  const [duties, companies, sites, techRes, jobs, activityRes, leaveRes] = await Promise.all([
    fetchAll<DutyRow>(
      () =>
        supabase
          .from("site_duties")
          .select(
            "id, project_code, site_id, map_url, start_date, end_date, notes, profiles(full_name), site_duty_technicians(technician_id, start_date, end_date)"
          )
          .eq("org_id", org.id)
          .order("start_date", { ascending: false })
          .order("id") as never
    ),
    fetchAll<{ id: string; name: string }>(() =>
      supabase.from("companies").select("id, name").eq("org_id", org.id).order("name").order("id")
    ),
    fetchAll<SiteOption>(() =>
      supabase
        .from("sites")
        .select("id, name, company_id, map_url")
        .eq("org_id", org.id)
        .order("name")
        .order("id")
    ),
    supabase
      .from("technicians")
      .select("id, name, nickname, color, active")
      .eq("org_id", org.id)
      .order("name"),
    // The jobs that hold a technician's days: the same ones save_site_duty_stays
    // refuses over (0084). Shown so the refusal does not come as a surprise.
    fetchAll<JobRow>(
      () =>
        supabase
          .from("work_orders")
          .select(
            "id, number, report_no, title, technician_id, scheduled_start, scheduled_end, work_order_technicians(technician_id)"
          )
          .eq("org_id", org.id)
          .not("scheduled_start", "is", null)
          .not("status", "in", "(review,completed,cancelled,declined)")
          .order("scheduled_start")
          .order("id") as never
    ),
    supabase
      .from("activities")
      .select("type, subject, due_date, end_date, activity_technicians(technician_id)")
      .eq("org_id", org.id)
      .in("type", ASSIGNABLE_TYPES)
      .eq("done", false)
      .not("due_date", "is", null),
    supabase
      .from("technician_days_off")
      .select("technician_id, start_date, end_date, title")
      .eq("org_id", org.id)
      .not("technician_id", "is", null)
      .gte("end_date", today),
  ]);

  const busy: Busy[] = [];
  for (const j of jobs) {
    const start = bangkokDay(j.scheduled_start);
    const end = j.scheduled_end && j.scheduled_end > j.scheduled_start ? bangkokDay(j.scheduled_end) : start;
    const people = new Set([j.technician_id, ...j.work_order_technicians.map((c) => c.technician_id)]);
    for (const technicianId of people) {
      if (technicianId) busy.push({ technicianId, start, end, blocks: true, label: `${woCode(j)} ${j.title}` });
    }
  }
  for (const a of rows(activityRes)) {
    const start = bangkokDay(a.due_date as string);
    const end = a.end_date ? bangkokDay(a.end_date as string) : start;
    for (const t of a.activity_technicians as { technician_id: string }[]) {
      busy.push({
        technicianId: t.technician_id,
        start,
        end,
        blocks: false,
        label: `${assignableLabel(a.type)} ${a.subject}`,
      });
    }
  }
  for (const l of rows(leaveRes)) {
    busy.push({
      technicianId: l.technician_id as string,
      start: l.start_date as string,
      end: l.end_date as string,
      blocks: false,
      label: `ลา ${l.title ?? ""}`.trim(),
    });
  }

  return (
    <SiteDutyView
      today={today}
      duties={duties.map(({ profiles, site_duty_technicians, ...d }) => ({
        ...d,
        by: profiles?.full_name ?? null,
        stays: site_duty_technicians.sort((a, b) => a.start_date.localeCompare(b.start_date)),
      }))}
      companies={companies}
      sites={sites}
      technicians={rows(techRes).map((t) => ({
        id: t.id as string,
        name: t.name as string,
        nickname: (t.nickname as string | null) ?? null,
        color: (t.color as string | null) ?? null,
        active: !!t.active,
      }))}
      busy={busy}
    />
  );
}
