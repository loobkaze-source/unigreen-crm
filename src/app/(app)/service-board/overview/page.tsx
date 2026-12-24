import type { Metadata } from "next";
import { requireFullAccess } from "@/lib/page-access";
import { bangkokDay } from "@/lib/format";
import { loadOverview } from "./load";
import { OverviewView } from "./overview-view";

export const metadata: Metadata = { title: "ภาพรวมเคส" };

export default async function ServiceOverviewPage() {
  const { supabase, org } = await requireFullAccess();
  const now = new Date();
  const data = await loadOverview(supabase, org.id, now);
  return <OverviewView {...data} today={bangkokDay(now)} />;
}
