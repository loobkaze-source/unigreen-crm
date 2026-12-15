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
      {/* Two ways out, each a control's height so it is a thumb's target on a
          tablet; the negative margin keeps the arrow on the page's left edge
          despite the padding. */}
      <div className="-ml-2 mb-2 flex flex-wrap items-center gap-x-1 text-sm print:hidden">
        <Link
          href={`/technicians/report?${periodQuery(period)}`}
          className="inline-flex h-(--control-h) items-center gap-2 whitespace-nowrap rounded-md px-2 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground active:bg-muted/70 active:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <ArrowLeft className="h-4 w-4" /> สรุปช่างทุกคน
        </Link>
        <Link
          href={`/technicians/${tech.id}`}
          className="inline-flex h-(--control-h) items-center whitespace-nowrap rounded-md px-2 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground active:bg-muted/70 active:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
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
