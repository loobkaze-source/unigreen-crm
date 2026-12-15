import Link from "next/link";
import type { Metadata } from "next";
import { ArrowLeft, ClipboardList } from "lucide-react";
import { getSessionContext } from "@/lib/data";
import { bangkokDay } from "@/lib/format";
import { parsePeriod, periodLabel, periodQuery, periodSlug } from "@/lib/report-period";
import { buildTechReport, loadPeriodData, type ReportTech } from "@/lib/work-report";
import { PageHeader } from "@/components/app/page-header";
import { EmptyState } from "@/components/ui/empty-state";
import { PeriodBar } from "@/components/app/work-report/period-bar";
import { ExportButtons } from "@/components/app/work-report/export-buttons";
import { ReportPrintStyles, TechReportSheet } from "@/components/app/work-report/tech-report-sheet";
import { techReportCsv } from "@/components/app/work-report/csv";

/** The tab title is the name "Save as PDF" offers. */
export const metadata: Metadata = { title: "รายงานการทำงาน" };

/**
 * รายงานการทำงานของฉัน — the technician's own week or month, for claiming
 * เบี้ยเลี้ยง: download it for Excel or print it to sign.
 *
 * Whose report it is comes from the signed-in account only, never from the
 * URL. Every org member may read every work order, so this lookup is what
 * keeps a technician to their own report.
 */
export default async function MyWorkReportPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const { supabase, org, userId } = await getSessionContext();
  const today = bangkokDay(new Date());
  const period = parsePeriod(await searchParams, today);

  const { data: tech, error } = await supabase
    .from("technicians")
    .select("id, name, nickname, active, team_id")
    .eq("org_id", org.id)
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw new Error(error.message);

  // A control's height, so it is a thumb's target on a phone; the negative
  // margin keeps the arrow on the page's left edge despite the padding.
  const back = (
    <Link
      href="/my-jobs"
      className="-ml-2 mb-2 flex h-(--control-h) w-fit items-center gap-2 whitespace-nowrap rounded-md px-2 text-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground active:bg-muted/70 active:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring print:hidden"
    >
      <ArrowLeft className="h-4 w-4" /> กลับไปงานของฉัน
    </Link>
  );

  if (!tech) {
    return (
      <div>
        {back}
        <PageHeader title="รายงานการทำงาน" />
        <EmptyState
          icon={ClipboardList}
          title="ยังไม่ได้เชื่อมบัญชีกับทะเบียนช่าง"
          description="บัญชีนี้ยังไม่ผูกกับรายชื่อช่าง จึงยังไม่มีรายงาน — แจ้งแอดมิน"
        />
      </div>
    );
  }

  const data = await loadPeriodData(supabase, org.id, period);
  const report = buildTechReport(tech as ReportTech, data);
  const generatedAt = new Date().toISOString();

  return (
    <div className="max-w-5xl pb-4">
      <ReportPrintStyles />
      {back}
      <div className="print:hidden">
        <PageHeader title="รายงานการทำงาน" subtitle={`${periodLabel(period)} · สำหรับเบิกเบี้ยเลี้ยง`}>
          <ExportButtons
            files={[
              {
                label: "ดาวน์โหลด Excel",
                filename: `รายงานการทำงาน_${tech.nickname || tech.name}_${periodSlug(period)}.csv`,
                rows: techReportCsv(report, period, generatedAt),
              },
            ]}
          />
        </PageHeader>
      </div>
      <PeriodBar key={periodQuery(period)} period={period} basePath="/my-jobs/report" today={today} />
      <TechReportSheet report={report} period={period} generatedAt={generatedAt} linkHelperJobs={false} />
    </div>
  );
}
