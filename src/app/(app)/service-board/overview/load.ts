import { fetchAll, rows, type SessionContext } from "@/lib/data";
import { SERVICE_BOARDS } from "@/lib/departments";
import { bangkokDay } from "@/lib/format";
import { isCaseClosed } from "@/lib/case-status";
import { SLA_JOB_COLUMNS, runningSla, type SlaJob } from "@/lib/sla";
import { siteProvince } from "@/lib/thai-region";
import type { SlaPriority } from "@/lib/database.types";

/** One case, down to what the charts count it by. */
export type OverviewCase = {
  board: string;
  type: string | null;
  /** The day it was opened, YYYY-MM-DD. */
  day: string;
  province: string | null;
  closed: boolean;
  /** Its SLA clock is still running and past due. */
  overdue: boolean;
};

export type OverviewJob = {
  board: string;
  type: string | null;
  day: string;
  province: string | null;
  done: boolean;
  /** Who leads it, if the job says. */
  lead: string | null;
  /** Everyone else on it, never the lead again. */
  helpers: string[];
};

export type OverviewTech = { id: string; name: string; nickname: string | null; active: boolean };

type SiteRow = { id: string; name: string | null; address: string | null; notes: string | null };
type CaseRow = {
  id: string;
  dept_code: string;
  case_type: string | null;
  case_date: string | null;
  created_at: string;
  status: string;
  site_id: string | null;
  sla_priority: SlaPriority | null;
  sla_due_at: string | null;
};
type JobRow = SlaJob & {
  id: string;
  board_key: string;
  type: string | null;
  status: string;
  case_id: string | null;
  site_id: string | null;
  technician_id: string | null;
  scheduled_start: string | null;
  created_at: string;
};

/**
 * Every case and job on the service boards, open and closed, with each site's
 * address already read into a province — so the addresses stay on the server
 * and the page can be filtered without asking for anything again.
 */
export async function loadOverview(
  supabase: SessionContext["supabase"],
  orgId: string,
  now: Date
): Promise<{ cases: OverviewCase[]; jobs: OverviewJob[]; technicians: OverviewTech[] }> {
  const boards: string[] = SERVICE_BOARDS.map((b) => b.value);
  const [caseRows, jobRows, siteRows, crewRows, techRes] = await Promise.all([
    fetchAll<CaseRow>(
      () =>
        supabase
          .from("cases")
          .select("id, dept_code, case_type, case_date, created_at, status, site_id, sla_priority, sla_due_at")
          .eq("org_id", orgId)
          .in("dept_code", boards)
          .order("id") as never
    ),
    fetchAll<JobRow>(
      () =>
        supabase
          .from("work_orders")
          .select(
            `id, board_key, type, case_id, site_id, technician_id, scheduled_start, created_at, ${SLA_JOB_COLUMNS}`
          )
          .eq("org_id", orgId)
          .in("board_key", boards)
          // Neither is work anyone has: called off, or turned down and waiting
          // for someone else.
          .not("status", "in", "(cancelled,declined)")
          .order("id") as never
    ),
    fetchAll<SiteRow>(
      () => supabase.from("sites").select("id, name, address, notes").eq("org_id", orgId).order("id") as never
    ),
    fetchAll<{ work_order_id: string; technician_id: string }>(
      () =>
        supabase
          .from("work_order_technicians")
          .select("work_order_id, technician_id")
          .eq("org_id", orgId)
          .order("id") as never
    ),
    supabase.from("technicians").select("id, name, nickname, active").eq("org_id", orgId).order("name"),
  ]);

  const province = new Map(siteRows.map((s) => [s.id, siteProvince(s)]));
  const caseById = new Map(caseRows.map((c) => [c.id, c]));
  const jobsOfCase = new Map<string, JobRow[]>();
  for (const j of jobRows) {
    if (j.case_id) jobsOfCase.set(j.case_id, [...(jobsOfCase.get(j.case_id) ?? []), j]);
  }
  const crew = new Map<string, Set<string>>();
  for (const r of crewRows) {
    const set = crew.get(r.work_order_id) ?? new Set<string>();
    crew.set(r.work_order_id, set.add(r.technician_id));
  }

  return {
    cases: caseRows.map((c) => {
      const sla = runningSla({ ...c, work_orders: jobsOfCase.get(c.id) });
      return {
        board: c.dept_code,
        type: c.case_type,
        day: bangkokDay(c.case_date ?? c.created_at),
        province: (c.site_id && province.get(c.site_id)) || null,
        closed: isCaseClosed(c.status),
        overdue: !!sla && Date.parse(sla.sla_due_at) < now.getTime(),
      };
    }),
    jobs: jobRows.map((j) => {
      const c = j.case_id ? caseById.get(j.case_id) : undefined;
      const siteId = j.site_id ?? c?.site_id;
      // A crew list usually names the lead as well: one job is one job.
      const helpers = [...(crew.get(j.id) ?? [])].filter((id) => id !== j.technician_id);
      return {
        board: j.board_key,
        type: c?.case_type ?? j.type,
        // When it was worked, else when it is due. Old jobs have neither, and
        // their case's date is nearer the truth than the day they were imported.
        day: bangkokDay(
          j.started_at ?? j.scheduled_start ?? c?.case_date ?? j.finished_at ?? j.completed_at ?? j.created_at
        ),
        province: (siteId && province.get(siteId)) || null,
        // ตรวจสอบ: the technician has finished; an admin has yet to sign it off.
        done: j.status === "completed" || j.status === "review",
        lead: j.technician_id,
        helpers,
      };
    }),
    technicians: rows<OverviewTech>(techRes as never),
  };
}
