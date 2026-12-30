import type { Metadata } from "next";
import { requireFullAccess } from "@/lib/page-access";
import { bangkokDay } from "@/lib/format";
import { loadRepairs } from "./load";
import { RepairsView } from "./repairs-view";

export const metadata: Metadata = { title: "แดชบอร์ดแจ้งซ่อม" };

export default async function SitesDashboardPage() {
  const { supabase, org } = await requireFullAccess();
  const data = await loadRepairs(supabase, org.id);
  return <RepairsView {...data} today={bangkokDay(new Date())} />;
}
