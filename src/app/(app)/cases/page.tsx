import { rows, fetchAll, fetchAllRes } from "@/lib/data";
import { SUPABASE_URL } from "@/lib/supabase/env";
import { CASE_ROLES, canSettleCases, hasRole } from "@/lib/roles";
import { CasesView } from "./cases-view";
import { searchedRecordNumber } from "@/lib/search";
import { requireFullAccess } from "@/lib/page-access";
import { CASE_DEPTS } from "./constants";
import { seekingTech } from "../work-orders/constants";
import { SLA_JOB_COLUMNS, slaStop, type SlaJob } from "@/lib/sla";
import type { SlaPriority } from "@/lib/database.types";

const CASES_PAGE_LIMIT = 200;

export default async function CasesPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; edit?: string }>;
}) {
  const { supabase, org, isAdmin, appRoles } = await requireFullAccess();
  const sp = await searchParams;
  const search = (sp.q ?? "").trim();
  // ?edit=<case id>, from the case's own page: open the form on that case.
  const editId = /^[0-9a-f-]{36}$/i.test(sp.edit ?? "") ? sp.edit! : null;
  const canManage = isAdmin || hasRole(appRoles, ...CASE_ROLES);

  // Attachments and linked assets ride along embedded — they used to be a
  // second wave of .in(...200 ids) queries serialized behind this one.
  const caseBase = () =>
    supabase
      .from("cases")
      .select(
        // work_orders: when each job started and finished, which is when the
        // case's SLA clock stops (see slaStop).
        `*, case_attachments(id, path, name, mime, created_at), case_assets(equipment_id, condition, equipment(name, serial_number)), work_orders(${SLA_JOB_COLUMNS}, billing, accepted_at)`
      )
      .eq("org_id", org.id);
  const newest = <Q extends { order: (c: string, o: object) => Q }>(q: Q) =>
    q
      .order("case_date", { ascending: false, nullsFirst: false })
      .order("created_at", { ascending: false });

  let searchOr: string | null = null;
  if (search) {
    const term = search.replace(/[%_]/g, "\\$&").replace(/[,()]/g, " ").trim();
    const ors = [
      `code.ilike.%${term}%`,
      `subject.ilike.%${term}%`,
      `employee.ilike.%${term}%`,
      `note.ilike.%${term}%`,
      // The number the customer quotes is the one they search by.
      `customer_wo_ref.ilike.%${term}%`,
    ];
    const n = searchedRecordNumber(search);
    if (n !== null) ors.push(`number.eq.${n}`);
    searchOr = ors.join(",");
  }

  // The newest of each board, plus every case still open or waiting to be
  // quoted or paid (ทำใบเสนอราคา, ขออนุมัติใบเสนอราคา, วางบิล), however old. One
  // newest-200 across all boards let a busy board push a quiet one's open
  // cases off the page. A search already narrows the list, so it is one query.
  const casesQuery = async () => {
    if (searchOr) return rows(await newest(caseBase().or(searchOr)).limit(CASES_PAGE_LIMIT));
    const [open, ...boards] = await Promise.all([
      fetchAll(() => newest(caseBase().not("status", "in", "(closed,settled)")).order("id")),
      ...CASE_DEPTS.map(async (d) =>
        rows(await newest(caseBase().eq("dept_code", d)).limit(CASES_PAGE_LIMIT))
      ),
    ]);
    const byId = new Map([...open, ...boards.flat()].map((c) => [c.id as string, c]));
    const at = (v: unknown) => (v ? Date.parse(v as string) : -Infinity);
    return [...byId.values()].sort(
      (a, b) => at(b.case_date) - at(a.case_date) || at(b.created_at) - at(a.created_at)
    );
  };

  const [listed, editRows, companiesRes, contactsRes, sitesRes, membersRes] =
    await Promise.all([
      casesQuery(),
      // On its own, as an old closed case is not among the listed ones.
      editId ? caseBase().eq("id", editId).then(rows) : [],
      fetchAllRes(() =>
        supabase
          .from("companies")
          .select("id, name")
          .eq("org_id", org.id)
          .order("name")
          .order("id")
      ),
      fetchAllRes(() =>
        supabase
          .from("contacts")
          .select("id, first_name, last_name, company_id")
          .eq("org_id", org.id)
          .order("first_name")
          .order("id")
      ),
      fetchAllRes(() =>
        supabase
          .from("sites")
          .select("id, name, company_id")
          .eq("org_id", org.id)
          .order("name")
          .order("id")
      ),
      supabase
        .from("organization_members")
        .select("user_id, app_roles")
        .eq("org_id", org.id),
    ]);

  const cases = [...listed, ...editRows.filter((e) => !listed.some((c) => c.id === e.id))];
  const companies = rows(companiesRes);
  const contacts = rows(contactsRes);
  const sites = rows(sitesRes);
  const members = rows(membersRes);

  // Who can be named on a case (user_id -> profile name), plus attachments for
  // the listed cases. A member holds a set of roles, so ask whether the role is
  // in it rather than whether it is the one.
  const holding = (role: string) =>
    members
      .filter((m) => ((m.app_roles as string[]) ?? []).includes(role))
      .map((m) => m.user_id as string);
  const supporterIds = holding("Technical Supporter");
  const dispatcherIds = holding("Dispatcher");
  const namedIds = [...new Set([...supporterIds, ...dispatcherIds])];
  // The one remaining dependent query: profiles keyed by the member ids
  // (no FK from organization_members to profiles, so no embed).
  const profilesRes = namedIds.length
    ? await supabase.from("profiles").select("id, full_name, email").in("id", namedIds)
    : { data: [], error: null };
  if (profilesRes.error) throw new Error(profilesRes.error.message);

  const nameOf = new Map(
    (profilesRes.data ?? []).map((p) => [
      p.id as string,
      (p.full_name as string) || (p.email as string) || "—",
    ])
  );
  const asOptions = (ids: string[]) =>
    ids.map((id) => ({ id, name: nameOf.get(id) ?? "—" })).sort((a, b) => a.name.localeCompare(b.name, "th"));
  const supporters = asOptions(supporterIds);
  const dispatchers = asOptions(dispatcherIds);

  type EmbeddedAttachment = {
    id: string;
    path: string;
    name: string | null;
    mime: string | null;
    created_at: string;
  };
  type EmbeddedCaseAsset = {
    equipment_id: string;
    condition: "operational" | "degraded" | "down" | null;
    equipment: { name: string; serial_number: string | null } | null;
  };
  const attachments = cases
    .flatMap((c) =>
      (((c as { case_attachments?: EmbeddedAttachment[] }).case_attachments ?? []).map(
        (a) => ({ ...a, case_id: c.id as string })
      ))
    )
    .sort((a, b) => a.created_at.localeCompare(b.created_at))
    .map((a) => ({
      id: a.id,
      case_id: a.case_id,
      path: a.path,
      name: a.name || "ไฟล์แนบ",
      mime: a.mime || "",
      url: `${SUPABASE_URL}/storage/v1/object/public/case-files/${a.path}`,
    }));
  // Names for the linked assets only — the form loads a site's assets when the
  // site is picked, instead of the whole register riding along every render.
  const assetNames: Record<string, string> = {};
  const caseAssets = cases.flatMap((c) =>
    (((c as { case_assets?: EmbeddedCaseAsset[] }).case_assets ?? []).map((r) => {
      const e = Array.isArray(r.equipment) ? r.equipment[0] : r.equipment;
      if (e) assetNames[r.equipment_id] = `${e.name}${e.serial_number ? ` · ${e.serial_number}` : ""}`;
      return {
        case_id: c.id as string,
        equipment_id: r.equipment_id,
        condition: r.condition ?? null,
      };
    }))
  );

  // When each case was first answered on site — the SLA clock's stop.
  const respondedAt: Record<string, string> = {};
  for (const c of cases) {
    const at = slaStop(
      c.sla_priority as SlaPriority | null,
      (c as { work_orders?: SlaJob[] }).work_orders
    );
    if (at) respondedAt[c.id as string] = at;
  }

  /**
   * How the case's work is charged, read from its jobs: มีค่าซ่อม when any job
   * is chargeable, otherwise the first of in-warranty or contract that a job
   * is marked with. Cancelled jobs count for nothing.
   */
  const billingByCase: Record<string, string> = {};
  for (const c of cases) {
    const jobs = ((c as { work_orders?: { status: string; billing: string | null }[] }).work_orders ?? [])
      .filter((j) => j.status !== "cancelled");
    const kind = ["paid", "warranty", "contract"].find((b) => jobs.some((j) => j.billing === b));
    if (kind) billingByCase[c.id as string] = kind;
  }

  /** Case id → how many of its jobs no technician has accepted yet (หาช่าง). */
  const seekingByCase: Record<string, number> = {};
  for (const c of cases) {
    const n = ((c as { work_orders?: { status: string; accepted_at: string | null }[] }).work_orders ?? [])
      .filter(seekingTech).length;
    if (n) seekingByCase[c.id as string] = n;
  }

  return (
    <CasesView
      cases={cases}
      respondedAt={respondedAt}
      billingByCase={billingByCase}
      seekingByCase={seekingByCase}
      initialQuery={search}
      initialEditId={editId}
      limitHit={listed.length >= CASES_PAGE_LIMIT}
      companies={companies ?? []}
      contacts={(contacts ?? []).map((c) => ({
        id: c.id,
        name: [c.first_name, c.last_name].filter(Boolean).join(" "),
        company_id: (c.company_id as string) ?? null,
      }))}
      sites={sites}
      assetNames={assetNames}
      caseAssets={caseAssets}
      supporters={supporters}
      dispatchers={dispatchers}
      attachments={attachments}
      canManage={canManage}
      canSettle={canSettleCases(isAdmin, appRoles)}
      orgId={org.id}
    />
  );
}
