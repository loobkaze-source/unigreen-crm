import { cache } from "react";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { row } from "@/lib/data";
import type { Quotation } from "@/lib/database.types";
import { requireFullAccess } from "@/lib/page-access";
import { canQuote } from "@/lib/roles";
import { QuotationSheet } from "./quotation-sheet";

type Params = { params: Promise<{ id: string; quoteId: string }> };

/** One fetch per request, shared by generateMetadata and the page. */
const load = cache(async (id: string, quoteId: string) => {
  const { supabase, org } = await requireFullAccess();
  return row<Quotation>(
    (await supabase
      .from("quotations")
      .select("*")
      .eq("id", quoteId)
      .eq("case_id", id)
      .eq("org_id", org.id)
      .maybeSingle()) as never
  );
});

/** The tab title is the file name "Save as PDF" offers, so it is named the way
 *  these files always have been: (เลขที่) สถานี ID… WO… */
export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { id, quoteId } = await params;
  const q = await load(id, quoteId);
  if (!q) return { title: "ใบเสนอราคา" };
  return {
    title: {
      absolute: [
        `(${q.quote_no})`,
        q.station_name,
        q.location_code ? `ID${q.location_code}` : "",
        q.wo_no ? `WO${q.wo_no}` : "",
      ]
        .filter(Boolean)
        .join(" "),
    },
  };
}

export default async function QuotationPrintPage({ params }: Params) {
  const { id, quoteId } = await params;
  const { isAdmin, appRoles } = await requireFullAccess();
  const q = await load(id, quoteId);
  if (!q) notFound();
  return (
    <QuotationSheet
      q={q}
      backHref={canQuote(isAdmin, appRoles) ? `/cases/${id}/quotations/${quoteId}` : `/cases/${id}`}
    />
  );
}
