import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { fetchAll, rows } from "@/lib/data";
import {
  eromOf,
  firstPerHeading,
  orderText,
  warrantyKind,
  type ApprovalItem,
  type ApprovalKind,
  type ApprovalPhoto,
  type ApprovalStatus,
  type EromContact,
} from "@/lib/erom-approval";
import { bangkokDay } from "@/lib/format";
import { requireFullAccess } from "@/lib/page-access";
import { quoteTotals, SHELL_TAX_ID, type QuoteLine } from "@/lib/quotation";
import { canQuote } from "@/lib/roles";
import { SUPABASE_URL } from "@/lib/supabase/env";
import { EromApprovalView, type Approval, type Candidate } from "./erom-approval-view";

export const metadata: Metadata = { title: "ขออนุมัติ EROM (CE07)" };

type QuoteRow = {
  id: string;
  case_id: string;
  quote_no: string;
  attention: string | null;
  location_code: string | null;
  wo_no: string | null;
  station_name: string | null;
  description: string | null;
  lines: QuoteLine[];
  discount_pct: number;
  vat_pct: number;
  cases: { code: string | null; note: string | null; status: string };
};

type ApprovalRow = {
  id: string;
  erom_id: string;
  kind: ApprovalKind;
  batch_name: string;
  subject: string;
  cc: string;
  status: ApprovalStatus;
  sent_at: string | null;
  decided_at: string | null;
  erom_approval_items: (ApprovalItem & { position: number; quotation_id: string | null; quotations: { case_id: string } | null })[];
};

type JobRow = {
  case_id: string;
  work_order_photos: { path: string; section: string | null; rotation: number | null }[];
};

export default async function EromApprovalPage() {
  const { supabase, org, isAdmin, appRoles } = await requireFullAccess();
  if (!canQuote(isAdmin, appRoles)) redirect("/cases");

  const [contactsRes, sites, approvals, quotes] = await Promise.all([
    supabase.from("erom_contacts").select("id, name, abbr, email").eq("org_id", org.id).order("abbr"),
    fetchAll<{ gsd_id: string; erom_id: string }>(
      () =>
        supabase
          .from("erom_sites")
          .select("gsd_id, erom_id")
          .eq("org_id", org.id)
          .order("gsd_id") as never
    ),
    fetchAll<ApprovalRow>(
      () =>
        supabase
          .from("erom_approvals")
          .select(
            "id, erom_id, kind, batch_name, subject, cc, status, sent_at, decided_at, erom_approval_items(quotation_id, quotations(case_id), position, gsd_id, wo_no, station_name, description, amount, reason)"
          )
          .eq("org_id", org.id)
          .order("created_at", { ascending: false })
          .order("id") as never
    ),
    // Only cases at ทำใบเสนอราคา are offered. The others not yet paid are read
    // too, so that a job quoted twice is seen whichever status its twin is in.
    fetchAll<QuoteRow>(
      () =>
        supabase
          .from("quotations")
          .select(
            "id, case_id, quote_no, attention, location_code, wo_no, station_name, description, lines, discount_pct, vat_pct, cases!inner(code, note, status, companies!inner(tax_id))"
          )
          .eq("org_id", org.id)
          .eq("cases.companies.tax_id", SHELL_TAX_ID)
          .neq("cases.status", "settled")
          .order("created_at")
          .order("id") as never
    ),
  ]);
  const contacts = rows<EromContact>(contactsRes as never);

  // Only an email still to be sent needs its photos.
  const caseIds = [
    ...new Set(
      approvals
        .filter((a) => a.status === "draft")
        .flatMap((a) => a.erom_approval_items.map((i) => i.quotations?.case_id ?? ""))
        .filter(Boolean)
    ),
  ];
  const jobs = caseIds.length
    ? await fetchAll<JobRow>(
        () =>
          supabase
            .from("work_orders")
            .select("case_id, work_order_photos(path, section, rotation)")
            .eq("org_id", org.id)
            .in("case_id", caseIds)
            .not("status", "in", "(cancelled,declined)")
            .order("created_at")
            .order("id")
            .order("position", { referencedTable: "work_order_photos" })
            .order("created_at", { referencedTable: "work_order_photos" }) as never
      )
    : [];
  const photosOf = (caseId: string | undefined): ApprovalPhoto[] =>
    jobs
      .filter((j) => j.case_id === caseId)
      .flatMap((j) => firstPerHeading(j.work_order_photos))
      .map((p) => ({
        heading: p.section!.trim(),
        url: `${SUPABASE_URL}/storage/v1/object/public/wo-photos/${p.path}`,
        turns: p.rotation ?? 0,
      }));

  const byId = new Map(contacts.map((c) => [c.id, c]));
  const byStation = new Map(sites.map((s) => [s.gsd_id, byId.get(s.erom_id) ?? null]));
  const taken = new Set(approvals.flatMap((a) => a.erom_approval_items.map((i) => i.quotation_id)));
  // Asked for twice, a job would be billed twice.
  const perWo = new Map<string, number>();
  for (const q of quotes) if (q.wo_no) perWo.set(q.wo_no, (perWo.get(q.wo_no) ?? 0) + 1);
  const candidates: Candidate[] = quotes
    .filter((q) => q.cases.status === "quoting" && !taken.has(q.id))
    .map((q) => {
      const note = q.cases.note ?? "";
      const { contact, source } = eromOf(
        byStation.get((q.location_code ?? "").trim()) ?? null,
        note,
        q.attention ?? "",
        contacts
      );
      return {
        quotationId: q.id,
        caseId: q.case_id,
        caseCode: q.cases.code ?? "",
        quoteNo: q.quote_no,
        gsdId: q.location_code ?? "",
        woNo: q.wo_no ?? "",
        station: q.station_name ?? "",
        description: orderText(note, q.description ?? ""),
        amount: quoteTotals(q.lines, Number(q.discount_pct), Number(q.vat_pct)).net,
        kind: warrantyKind(note),
        eromId: contact?.id ?? null,
        source,
        repeatedWo: (perWo.get(q.wo_no ?? "") ?? 0) > 1,
      };
    });

  return (
    <EromApprovalView
      contacts={contacts}
      candidates={candidates}
      approvals={approvals.map(
        ({ erom_approval_items: items, ...a }): Approval => ({
          ...a,
          items: items
            .sort((x, y) => x.position - y.position)
            .map(({ quotations: q, ...i }) => ({
              ...i,
              amount: Number(i.amount),
              photos: photosOf(q?.case_id),
            })),
        })
      )}
      today={bangkokDay(new Date())}
    />
  );
}
