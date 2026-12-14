import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { requireFullAccess } from "@/lib/page-access";
import { bangkokDay } from "@/lib/format";
import { parsePeriod, periodLabel, periodQuery, periodSlug } from "@/lib/report-period";
import { buildTechReport, loadPeriodData } from "@/lib/work-report";
import { PageHeader } from "@/components/app/page-header";
import { PeriodBar } from "@/components/app/work-report/period-bar";
import { ExportButtons } from "@/components/app/work-report/export-buttons";
import { ReportPrintStyles, TechReportSheet } from "@/components/app/work-report/tech-report-sheet";
import { techName, techReportCsv } from "@/components/app/work-report/csv";

export const metadata: Metadata = { title: "รายงานการทำงานช่าง" };

/**
 * One technician's work report, as the admin sees it — the same document the
 * technician prints from งานของฉัน, for any of them and any period.
 * Admin only: it is what allowances are paid and people are evaluated on.
 */
export default async function TechnicianWorkReportPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const { id } = await params;
  const { supabase, org, isAdmin } = await requireFullAccess();
  if (!isAdmin) notFound();

  const today = bangkokDay(new Date());
  const period = parsePeriod(await searchParams, today);
  const data = await loadPeriodData(supabase, org.id, period);
  const tech = data.techs.find((t) => t.id === id);
  if (!tech) notFound();

  const report = buildTechReport(tech, data);
  const generatedAt = new Date().toISOString();

  return (
    <div className="max-w-5xl pb-4">
      <ReportPrintStyles />
      <div className="mb-4 flex flex-wrap gap-x-5 gap-y-2 text-sm print:hidden">
        <Link
          href={`/technicians/report?${periodQuery(period)}`}
          className="inline-flex items-center gap-2 text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="h-4 w-4" /> สรุปช่างทุกคน
        </Link>
        <Link href={`/technicians/${tech.id}`} className="text-muted-foreground hover:text-foreground">
          ประวัติรับ/ปฏิเสธงาน
        </Link>
      </div>
      <div className="print:hidden">
        <PageHeader title={techName(tech)} subtitle={`รายงานการทำงาน · ${periodLabel(period)}`}>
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
      <PeriodBar
        key={periodQuery(period)}
        period={period}
        basePath={`/technicians/${tech.id}/report`}
        today={today}
      />
      <TechReportSheet report={report} period={period} generatedAt={generatedAt} />
    </div>
  );
}
