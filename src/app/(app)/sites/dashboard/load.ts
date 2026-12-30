import { fetchAll, type SessionContext } from "@/lib/data";
import { bangkokDay } from "@/lib/format";
import { caseNature, type CaseNature } from "@/lib/case-nature";
import { siteProvince } from "@/lib/thai-region";

/** One case, down to what the rankings count it by. */
export type RepairCase = {
  /** The day it was opened, YYYY-MM-DD. */
  day: string;
  nature: CaseNature;
  siteId: string | null;
  companyId: string | null;
  /** Read from the site's address; null when it names none. */
  province: string | null;
  /** Each machine once, however many of its jobs name it. */
  machineIds: string[];
};
export type RepairMachine = {
  id: string;
  code: number | null;
  name: string;
  /** Null when the record does not say what it is. */
  kind: string | null;
  serial: string | null;
  site: string | null;
};
export type RepairSite = { id: string; name: string };
export type RepairCompany = { id: string; name: string; tags: string[] };

const MACHINE = "equipment(id, code, name, category, serial_number, sites(name))";

type EquipmentRow = {
  id: string;
  code: number | null;
  name: string;
  category: string | null;
  serial_number: string | null;
  sites: { name: string } | null;
};
type Link = { equipment: EquipmentRow | null };
type CaseRow = {
  id: string;
  subject: string | null;
  case_date: string | null;
  created_at: string;
  site_id: string | null;
  sites: { name: string; address: string | null; notes: string | null } | null;
  company_id: string | null;
  companies: { name: string; tags: string[] | null } | null;
  case_assets: Link[];
  work_orders: { status: string; job_classes: string[] | null; work_order_assets: Link[] }[];
};

/** The old asset list wrote "-" for a field nobody filled in. */
const said = (v: string | null) => {
  const t = v?.trim();
  return t && t !== "-" ? t : null;
};

/**
 * Every case with its site and the machines it was about. The machines are
 * those ticked on the case and on its jobs: which one is at fault is often
 * only known once a technician has been.
 */
export async function loadRepairs(
  supabase: SessionContext["supabase"],
  orgId: string
): Promise<{
  cases: RepairCase[];
  machines: RepairMachine[];
  sites: RepairSite[];
  companies: RepairCompany[];
}> {
  const caseRows = await fetchAll<CaseRow>(
    () =>
      supabase
        .from("cases")
        .select(
          `id, subject, case_date, created_at, site_id, sites(name, address, notes), ` +
            `company_id, companies(name, tags), case_assets(${MACHINE}), ` +
            `work_orders(status, job_classes, work_order_assets(${MACHINE}))`
        )
        .eq("org_id", orgId)
        .order("id") as never
  );

  const machines = new Map<string, RepairMachine>();
  const sites = new Map<string, RepairSite>();
  const companies = new Map<string, RepairCompany>();
  const cases = caseRows.map((c): RepairCase => {
    if (c.site_id && c.sites) sites.set(c.site_id, { id: c.site_id, name: c.sites.name });
    if (c.company_id && c.companies)
      companies.set(c.company_id, {
        id: c.company_id,
        name: c.companies.name,
        tags: c.companies.tags ?? [],
      });
    const jobs = c.work_orders.filter((w) => w.status !== "cancelled");
    const ids = new Set<string>();
    for (const { equipment: e } of [...c.case_assets, ...jobs.flatMap((w) => w.work_order_assets)]) {
      if (!e) continue;
      ids.add(e.id);
      if (!machines.has(e.id))
        machines.set(e.id, {
          id: e.id,
          code: e.code,
          name: e.name,
          kind: said(e.category),
          serial: said(e.serial_number),
          site: e.sites?.name ?? null,
        });
    }
    return {
      day: bangkokDay(c.case_date ?? c.created_at),
      nature: caseNature({
        subject: c.subject,
        kinds: [...ids].map((id) => machines.get(id)!.kind).filter((k) => k !== null),
        jobClasses: jobs.flatMap((w) => w.job_classes ?? []),
      }),
      siteId: c.site_id,
      companyId: c.company_id,
      province: c.sites ? siteProvince(c.sites) : null,
      machineIds: [...ids],
    };
  });
  return {
    cases,
    machines: [...machines.values()],
    sites: [...sites.values()],
    companies: [...companies.values()],
  };
}
