import { cookies } from "next/headers";
import { SLA_JOB_COLUMNS, slaStop, type SlaJob } from "@/lib/sla";
import type { SlaPriority } from "@/lib/database.types";
import { rows } from "@/lib/data";
import { SERVICE_BOARDS } from "@/lib/departments";
import { ServiceBoardView } from "./service-board-view";
import { requireFullAccess } from "@/lib/page-access";
import { UI_COOKIE } from "./ui-state";

// ตรวจสอบ stays on the board: the work is done but an admin has yet to sign it off.
const OPEN_STATUSES = ["new", "scheduled", "declined", "in_progress", "on_hold", "review"];
// A case on hold is still open work, as a job on hold is.
const OPEN_CASE_STATUSES = ["open", "in_progress", "on_hold", "review"];

/** A to-one embed comes back as an object; the generated types say array. */
const embeddedName = (v: unknown): string | null => {
  const row = Array.isArray(v) ? v[0] : v;
  return (row as { name?: string } | null)?.name ?? null;
};

export default async function ServiceBoardPage() {
  const { supabase, org } = await requireFullAccess();
  const uiCookie = (await cookies()).get(UI_COOKIE)?.value ?? "";

  // Everyone who can open this page sees every service board.
  const boardKeys: string[] = SERVICE_BOARDS.map((d) => d.value);

  // One parallel wave: the pending rounds are filtered through their
  // contract's board with an inner join instead of a dependent second query.
  const [casesRes, woRes, contractsRes, techRes, visitsRes] = await Promise.all([
    // A case belongs to the board that opened it (its code starts with it).
    supabase
      .from("cases")
      // work_orders: when each job started and finished — the SLA clock's stop.
      .select(
        `id, code, number, subject, status, dept_code, case_type, case_date, employee, sites(name), sla_priority, sla_due_at, work_orders(${SLA_JOB_COLUMNS})`
      )
      .eq("org_id", org.id)
      .in("dept_code", boardKeys)
      .in("status", OPEN_CASE_STATUSES)
      .order("case_date", { ascending: false, nullsFirst: false }),
    supabase
      .from("work_orders")
      .select(
        "id, number, report_no, title, status, board_key, scheduled_start, job_classes, billing, technician_id, sites(name)"
      )
      .eq("org_id", org.id)
      .in("board_key", boardKeys)
      .in("status", OPEN_STATUSES)
      .order("scheduled_start", { ascending: true }),
    supabase
      .from("service_contracts")
      .select("id, title, board_key, site_id, status, sites(name)")
      .eq("org_id", org.id)
      .in("board_key", boardKeys)
      .eq("status", "active"),
    supabase.from("technicians").select("id, name, nickname").eq("org_id", org.id),
    supabase
      .from("service_visits")
      .select(
        "id, contract_id, seq, due_date, status, work_orders(status), service_contracts!inner(board_key, status)"
      )
      .eq("org_id", org.id)
      .eq("status", "pending")
      .in("service_contracts.board_key", boardKeys)
      .eq("service_contracts.status", "active")
      .order("due_date", { ascending: true }),
  ]);

  type VisitRow = {
    id: string;
    contract_id: string;
    seq: number;
    due_date: string;
    status: string;
    work_orders: { status: string } | null;
    service_contracts: unknown;
  };
  /**
   * A round whose job is finished is served, and 0048 made the job the only
   * evidence of that — but this board went on reading the visit's own status,
   * so ninety-four rounds with a completed job on them still sat here as owed
   * while the contract page counted them done.
   */
  const visits = rows<VisitRow>(visitsRes as never)
    .filter((v) => v.work_orders?.status !== "completed")
    .map((v) => ({
      id: v.id,
      contract_id: v.contract_id,
      seq: v.seq,
      due_date: v.due_date,
      status: v.status,
    }));

  return (
    <ServiceBoardView
      uiCookie={uiCookie}
      boards={SERVICE_BOARDS.filter((d) => boardKeys.includes(d.value))}
      cases={rows(casesRes).map((c) => ({
        id: c.id as string,
        code: (c.code as string) ?? null,
        number: (c.number as number) ?? null,
        subject: c.subject as string,
        status: c.status as string,
        dept_code: (c.dept_code as string) ?? null,
        case_type: (c.case_type as string) ?? null,
        case_date: (c.case_date as string) ?? null,
        employee: (c.employee as string) ?? null,
        site: embeddedName(c.sites),
        sla_priority: (c.sla_priority as SlaPriority) ?? null,
        sla_due_at: (c.sla_due_at as string) ?? null,
        responded_at: slaStop(c.sla_priority as SlaPriority | null, c.work_orders as SlaJob[] | null),
      }))}
      workOrders={rows(woRes).map((w) => ({
        id: w.id as string,
        number: (w.number as number) ?? null,
        report_no: (w.report_no as string) ?? null,
        title: w.title as string,
        status: w.status as string,
        board_key: (w.board_key as string) ?? null,
        scheduled_start: (w.scheduled_start as string) ?? null,
        job_classes: (w.job_classes as string[]) ?? [],
        billing: (w.billing as string) ?? null,
        technician_id: (w.technician_id as string) ?? null,
        site: embeddedName(w.sites),
      }))}
      // The title alone is "Solar PM 5Y" 57 times over; the site is what
      // tells one row from the next.
      contracts={rows(contractsRes).map((c) => ({
        id: c.id as string,
        title: c.title as string,
        board_key: (c.board_key as string) ?? null,
        site_id: (c.site_id as string) ?? null,
        site: embeddedName(c.sites),
      }))}
      visits={visits}
      technicians={rows(techRes)}
    />
  );
}
