import { cache } from "react";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { row } from "@/lib/data";
import type { Quotation } from "@/lib/database.types";
import { requireFullAccess } from "@/lib/page-access";
import { canQuote } from "@/lib/roles";
import { createAdminClient } from "@/lib/supabase/admin";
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

/** The signer's signature as a data URL: the picture is private and is given no
 *  address of its own. An error is thrown, so a sheet that should be signed is
 *  never printed looking as if it were not meant to be. */
async function signatureOf(profileId: string | null): Promise<string | null> {
  if (!profileId) return null;
  const { supabase } = await requireFullAccess();
  const p = row<{ signature_path: string | null }>(
    (await supabase
      .from("profiles")
      .select("signature_path")
      .eq("id", profileId)
      .maybeSingle()) as never
  );
  if (!p?.signature_path) return null;
  const { data, error } = await createAdminClient()
    .storage.from("signatures")
    .download(p.signature_path);
  if (error) throw error;
  return `data:image/png;base64,${Buffer.from(await data.arrayBuffer()).toString("base64")}`;
}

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
  const [prepared, approved] = await Promise.all([
    signatureOf(q.prepared_by_id),
    signatureOf(q.approved_by_id),
  ]);
  return (
    <QuotationSheet
      q={q}
      signatures={{ prepared, approved }}
      backHref={canQuote(isAdmin, appRoles) ? `/cases/${id}/quotations/${quoteId}` : `/cases/${id}`}
    />
  );
}
