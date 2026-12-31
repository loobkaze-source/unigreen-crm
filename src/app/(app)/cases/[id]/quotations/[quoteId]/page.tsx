import { notFound, redirect } from "next/navigation";
import type { Metadata } from "next";
import { row, rows } from "@/lib/data";
import type { Quotation } from "@/lib/database.types";
import { bangkokDay } from "@/lib/format";
import { requireFullAccess } from "@/lib/page-access";
import {
  CARRIED,
  CARRIED_SENDER,
  SHELL_TAX_ID,
  faultOf,
  fullCompanyName,
  nextQuoteNo,
  quoteNoPrefix,
  stationOf,
  type QuoteFields,
  type QuoteLine,
} from "@/lib/quotation";
import { canQuote } from "@/lib/roles";
import { siteProvince } from "@/lib/thai-region";
import { QuotationForm, type PriceItem, type Signer } from "./quotation-form";

export const metadata: Metadata = { title: "ใบเสนอราคา" };

type CaseRow = {
  id: string;
  code: string | null;
  subject: string;
  note: string | null;
  customer_wo_ref: string | null;
  company_id: string | null;
  companies: {
    name: string;
    tax_id: string | null;
    phone: string | null;
    address: string | null;
  } | null;
  sites: { name: string; address: string | null; notes: string | null } | null;
};
type PartRow = {
  name: string;
  qty: number;
  unit: string | null;
  unit_price: number | null;
  product_id: string | null;
  work_orders: { status: string };
};

/** Before there is any quotation to take them from. */
const BLANK: QuoteFields = {
  quote_no: "",
  issue_date: "",
  customer_name: "",
  attention: "",
  tel: "",
  mobile: "",
  address: "",
  subject: "",
  station_name: "",
  location_code: "",
  wo_ref: "N/A",
  wo_no: "",
  description: "",
  lines: [],
  discount_pct: 0,
  vat_pct: 7,
  delivery: "N/A",
  payment: "",
  valid_until: "1 Month",
  sale_contact: "",
  sale_phone: "",
  sale_email: "",
  prepared_by: "",
  prepared_title: "",
  prepared_by_id: "",
  approved_by: "",
  approved_title: "",
  approved_by_id: "",
};

/** A saved row as the form holds it: no nulls. */
function asFields(q: Quotation): QuoteFields {
  const out: Record<string, unknown> = {};
  for (const k of Object.keys(BLANK)) out[k] = q[k as keyof Quotation] ?? "";
  return out as QuoteFields;
}

/** /cases/<id>/quotations/new, or the id of one already made. */
export default async function QuotationPage({
  params,
}: {
  params: Promise<{ id: string; quoteId: string }>;
}) {
  const { id, quoteId } = await params;
  const { supabase, org, isAdmin, appRoles } = await requireFullAccess();
  const isNew = quoteId === "new";
  if (!canQuote(isAdmin, appRoles))
    redirect(isNew ? `/cases/${id}` : `/cases/${id}/quotations/${quoteId}/print`);

  const c = row<CaseRow>(
    (await supabase
      .from("cases")
      .select(
        "id, code, subject, note, customer_wo_ref, company_id, companies(name, tax_id, phone, address), sites(name, address, notes)"
      )
      .eq("id", id)
      .eq("org_id", org.id)
      .maybeSingle()) as never
  );
  if (!c) notFound();
  const isShell = c.companies?.tax_id === SHELL_TAX_ID;

  const today = bangkokDay(new Date());
  const [itemsRes, savedRes, lastRes, senderRes, usedRes, partsRes, signersRes] = await Promise.all([
    // Never another customer's price. Shell's is its contract list and nothing
    // else; anyone else may also be sold what is priced for everybody.
    (() => {
      const q = supabase
        .from("products")
        .select("id, list_code, sku, name, unit, price, category")
        .eq("org_id", org.id)
        .eq("active", true)
        .limit(1000);
      if (!c.company_id) return q.is("company_id", null);
      return isShell
        ? q.eq("company_id", c.company_id)
        : q.or(`company_id.eq.${c.company_id},company_id.is.null`);
    })(),
    isNew
      ? Promise.resolve({ data: null, error: null })
      : supabase
          .from("quotations")
          .select("*")
          .eq("id", quoteId)
          .eq("case_id", id)
          .eq("org_id", org.id)
          .maybeSingle(),
    // The last one to this customer. Another's addressee and discount must not
    // get onto this paper.
    isNew && c.company_id
      ? supabase
          .from("quotations")
          .select("*, cases!inner(company_id)")
          .eq("org_id", org.id)
          .eq("cases.company_id", c.company_id)
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    isNew
      ? supabase
          .from("quotations")
          .select("*")
          .eq("org_id", org.id)
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    isNew
      ? supabase
          .from("quotations")
          .select("quote_no")
          .eq("org_id", org.id)
          .like("quote_no", `${quoteNoPrefix(today)}%`)
          .limit(1000)
      : Promise.resolve({ data: [], error: null }),
    isNew
      ? supabase
          .from("work_order_parts")
          .select("name, qty, unit, unit_price, product_id, work_orders!inner(status)")
          .eq("work_orders.case_id", id)
          .neq("work_orders.status", "cancelled")
          .order("created_at")
      : Promise.resolve({ data: [], error: null }),
    supabase
      .from("profiles")
      .select("id, full_name, email")
      .not("signature_path", "is", null)
      .order("full_name"),
  ]);
  const signers = rows<Signer>(signersRes as never);

  const items = (rows(itemsRes) as PriceItem[]).sort(
    (a, b) =>
      (a.category ?? "").localeCompare(b.category ?? "", "th") ||
      (a.list_code ?? "").localeCompare(b.list_code ?? "", "en", { numeric: true })
  );

  let initial: QuoteFields;
  if (isNew) {
    const last = row<Quotation>(lastRes as never);
    const sender = row<Quotation>(senderRes as never);
    const byId = new Map(items.map((p) => [p.id, p]));
    const siteName = c.sites?.name ?? "";
    const station = isShell
      ? stationOf(c.subject, siteName)
      : { code: "", name: fullCompanyName(siteName) };
    const fault = isShell ? faultOf(c.note ?? "") : (c.note ?? "").trim();
    // What the technician already recorded as used on the case's jobs.
    const lines: QuoteLine[] = rows<PartRow>(partsRes as never).map((p) => {
      const item = p.product_id ? byId.get(p.product_id) : undefined;
      return {
        product_id: item?.id ?? null,
        code: item?.list_code ?? "",
        name: item?.name ?? p.name,
        note: "",
        qty: Number(p.qty),
        unit: p.unit ?? "",
        unit_price: Number(p.unit_price ?? item?.price ?? 0),
      };
    });
    initial = {
      ...BLANK,
      ...(last
        ? Object.fromEntries(CARRIED.map((k) => [k, last[k] ?? ""]))
        : {
            customer_name: fullCompanyName(c.companies?.name ?? ""),
            tel: c.companies?.phone ?? "",
            address: c.companies?.address ?? "",
            ...(sender
              ? Object.fromEntries(CARRIED_SENDER.map((k) => [k, sender[k] ?? ""]))
              : null),
          }),
      quote_no: nextQuoteNo(today, rows(usedRes).map((q) => q.quote_no as string)),
      issue_date: today,
      subject: fault,
      description: fault,
      station_name: station.name,
      location_code: station.code,
      // The field also takes a TRCloud QO number, which is not Shell's WO.
      wo_no: /^\s*QO/i.test(c.customer_wo_ref ?? "")
        ? ""
        : (c.customer_wo_ref ?? "").replace(/^\s*WO[\s.:-]*/i, ""),
      lines,
    };
  } else {
    const saved = row<Quotation>(savedRes as never);
    if (!saved) notFound();
    initial = asFields(saved);
  }
  // Someone whose signature has since been taken away signs nothing.
  for (const k of ["prepared_by_id", "approved_by_id"] as const)
    if (!signers.some((s) => s.id === initial[k])) initial[k] = "";

  return (
    <QuotationForm
      // A different quotation is a different form, not this one refilled.
      key={quoteId}
      caseId={id}
      caseCode={c.code}
      quoteId={isNew ? null : quoteId}
      initial={initial}
      items={items}
      isShell={isShell}
      signers={signers}
      province={c.sites ? siteProvince(c.sites) : null}
    />
  );
}
