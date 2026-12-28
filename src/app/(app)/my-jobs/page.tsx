import { getSessionContext, rows, fetchAll } from "@/lib/data";
import { SUPABASE_URL } from "@/lib/supabase/env";
import type { WorkOrder } from "@/lib/database.types";
import { bangkokDay, bangkokInputToIso } from "@/lib/format";
import { ASSIGNABLE_TYPES } from "@/lib/activity-types";
import { ActivityCards, type MyActivity } from "./activity-cards";
import { MyJobsView } from "./my-jobs-view";
import { SiteDutyCards, type MyDuty } from "./site-duty-cards";

type ContactEmbed = {
  first_name: string;
  last_name: string | null;
  phone: string | null;
} | null;

type JobRow = WorkOrder & {
  companies: { name: string; phone: string | null } | null;
  contacts: ContactEmbed;
  /** The lead, read only for jobs someone else leads. */
  technicians?: { name: string; nickname: string | null } | null;
  sites:
    | {
        id: string;
        name: string;
        address: string | null;
        map_url: string | null;
        contacts: ContactEmbed;
      }
    | null;
};

const DONE_STATUSES = ["review", "completed", "cancelled"];
/** Finished jobs shown — enough to re-open one to re-sign or print. */
const RECENT_DONE = 20;

const contactName = (c: ContactEmbed) =>
  c ? [c.first_name, c.last_name].filter(Boolean).join(" ") : null;

/**
 * "งานของฉัน" — the field technician's home screen, built phone-first.
 * Shows only the work orders assigned to the signed-in user's technician
 * record, grouped by urgency so the next job is the first thing on screen.
 */
export default async function MyJobsPage() {
  const { supabase, org, userId } = await getSessionContext();

  // The signed-in user maps to a row in `technicians` (technicians.user_id).
  const { data: tech, error: techErr } = await supabase
    .from("technicians")
    .select("id, name, nickname")
    .eq("org_id", org.id)
    .eq("user_id", userId)
    .maybeSingle();
  if (techErr) throw new Error(techErr.message);

  if (!tech) {
    return (
      <MyJobsView linked={false} technicianName={null} jobs={[]} doneTotal={0} orgId={org.id} />
    );
  }

  // Everything a technician needs on site rides along embedded — customer,
  // site (with its default contact), and the person named on the job. This
  // page is opened over mobile data, where each extra round trip is felt.
  const select =
    "*, companies(name, phone), contacts(first_name, last_name, phone), sites(id, name, address, map_url, contacts(first_name, last_name, phone))";
  const mine = () =>
    supabase.from("work_orders").select(select).eq("org_id", org.id).eq("technician_id", tech.id);

  // Two lists, not one capped list: a single "first 200 by date" filled up
  // with old finished jobs, and once a technician had 200 of those, newly
  // assigned work never reached the page at all. Every unfinished job, then
  // only the most recent finished ones (and how many there are in all).
  // Jobs they go on as ลูกทีม, someone else leading: open ones only, to look at.
  const helping = async () => {
    const crewRows = await fetchAll<{ work_order_id: string }>(
      () =>
        supabase
          .from("work_order_technicians")
          .select("work_order_id")
          .eq("org_id", org.id)
          .eq("technician_id", tech.id)
          .order("work_order_id") as never
    );
    const ids = crewRows.map((r) => r.work_order_id);
    const out: JobRow[] = [];
    // In batches: the ids travel in the address of the request.
    for (let i = 0; i < ids.length; i += 100) {
      out.push(
        ...rows<JobRow>(
          (await supabase
            .from("work_orders")
            .select(`${select}, technicians!work_orders_technician_id_fkey(name, nickname)`)
            .eq("org_id", org.id)
            .in("id", ids.slice(i, i + 100))
            // No lead means it was turned down and is waiting for someone else.
            .not("technician_id", "is", null)
            .neq("technician_id", tech.id)
            .not("status", "in", `(${DONE_STATUSES.join(",")})`)) as never
        )
      );
    }
    return out;
  };

  const todayIso = bangkokInputToIso(bangkokDay(new Date()));
  const [openRows, doneRes, helpRows, dutyRes, activityRes] = await Promise.all([
    fetchAll<JobRow>(
      () =>
        mine()
          .not("status", "in", `(${DONE_STATUSES.join(",")})`)
          .order("scheduled_start", { ascending: true, nullsFirst: false })
          .order("id") as never
    ),
    supabase
      .from("work_orders")
      .select(select, { count: "exact" })
      .eq("org_id", org.id)
      .eq("technician_id", tech.id)
      .in("status", DONE_STATUSES)
      .order("completed_at", { ascending: false, nullsFirst: false })
      .order("updated_at", { ascending: false })
      .limit(RECENT_DONE),
    helping(),
    // Site-duty now or ahead: where they are to be, and how to get there.
    supabase
      .from("site_duties")
      .select(
        "id, project_code, map_url, notes, sites(name, address), site_duty_technicians!inner(technician_id, start_date, end_date)"
      )
      .eq("org_id", org.id)
      .eq("site_duty_technicians.technician_id", tech.id)
      // Their own stays, the ones not over.
      .gte("site_duty_technicians.end_date", bangkokDay(new Date())),
    // Meetings, courses and exams they are to attend: on now, today's, those
    // ahead, and any still without a date.
    supabase
      .from("activities")
      .select("id, type, subject, body, due_date, end_date, activity_technicians!inner(technician_id)")
      .eq("org_id", org.id)
      .eq("activity_technicians.technician_id", tech.id)
      .in("type", ASSIGNABLE_TYPES)
      .eq("done", false)
      .or(`due_date.gte.${todayIso},end_date.gte.${todayIso},due_date.is.null`)
      .order("due_date", { nullsFirst: false }),
  ]);
  // Extra to the jobs: a failure here must not keep them off the screen.
  if (dutyRes.error) console.error("[my-jobs] site-duty:", dutyRes.error.message);
  if (activityRes.error) console.error("[my-jobs] activities:", activityRes.error.message);
  // By time again, now that two lists are one; no time goes last, as before.
  const openAll = [...openRows, ...helpRows].sort((a, b) =>
    (a.scheduled_start ?? "9999").localeCompare(b.scheduled_start ?? "9999")
  );
  const workOrders = [...openAll, ...rows<JobRow>(doneRes as never)];
  const doneTotal = doneRes.count ?? 0;

  const jobs = workOrders.map((w) => {
    // Prefer the person named on the job; fall back to the site's contact.
    const contact = w.contacts ?? w.sites?.contacts ?? null;
    return {
      id: w.id,
      number: w.number,
      report_no: w.report_no,
      title: w.title,
      status: w.status,
      type: w.type,
      priority: w.priority,
      job_classes: w.job_classes,
      board: w.board_key,
      scheduled_start: w.scheduled_start,
      scheduled_end: w.scheduled_end,
      accepted_at: w.accepted_at,
      started_at: w.started_at,
      company: w.companies?.name ?? null,
      companyPhone: w.companies?.phone ?? null,
      contactName: contactName(contact),
      contactPhone: contact?.phone ?? null,
      siteName: w.sites?.name ?? null,
      // The WO carries its own copy of the address/map for ad-hoc locations.
      address: w.site_address || w.sites?.address || null,
      mapUrl: w.site_map_url || w.sites?.map_url || null,
      signatureUrl: w.signature_path
        ? `${SUPABASE_URL}/storage/v1/object/public/wo-photos/${w.signature_path}`
        : null,
      signedBy: w.signed_by,
      signedAt: w.signed_at,
      ledBy:
        w.technician_id === tech.id
          ? null
          : w.technicians?.nickname || w.technicians?.name || "ช่างคนอื่น",
    };
  });

  return (
    <MyJobsView
      linked
      technicianName={(tech.nickname as string) || (tech.name as string)}
      jobs={jobs}
      doneTotal={doneTotal}
      orgId={org.id}
      notice={
        <>
          <SiteDutyCards duties={(dutyRes.data ?? []) as unknown as MyDuty[]} />
          <ActivityCards activities={(activityRes.data ?? []) as unknown as MyActivity[]} />
        </>
      }
    />
  );
}
