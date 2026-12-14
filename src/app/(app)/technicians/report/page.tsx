import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { requireFullAccess } from "@/lib/page-access";
import { bangkokDay, fmtDateTime } from "@/lib/format";
import { MAX_JOB_HOURS, dmy, fmtMinutes, parsePeriod, periodLabel, periodQuery, periodSlug } from "@/lib/report-period";
import { buildTechReport, loadPeriodData } from "@/lib/work-report";
import { PageHeader } from "@/components/app/page-header";
import { PeriodBar } from "@/components/app/work-report/period-bar";
import { ExportButtons } from "@/components/app/work-report/export-buttons";
import { ReportPrintStyles } from "@/components/app/work-report/tech-report-sheet";
import { teamDetailCsv, teamSummaryCsv } from "@/components/app/work-report/csv";
import { sarabun } from "@/app/(app)/work-orders/[id]/print-styles";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "สรุปการทำงานช่าง" };

/**
 * Every technician's period on one table — days, jobs, hours, accepts and
 * declines — with each name opening their full report. Two downloads: the
 * totals (one line per person) and every job of everyone, for accounting.
 * Admin only.
 */
export default async function TeamWorkReportPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const { supabase, org, isAdmin } = await requireFullAccess();
  if (!isAdmin) notFound();

  const today = bangkokDay(new Date());
  const period = parsePeriod(await searchParams, today);
  const data = await loadPeriodData(supabase, org.id, period);
  // Everyone still on the roster, and anyone who has left but worked in the period.
  const reports = data.techs
    .map((t) => buildTechReport(t, data))
    .filter((r) => r.tech.active || r.summary.jobs > 0)
    .sort((a, b) => b.summary.daysWorked - a.summary.daysWorked || b.summary.jobs - a.summary.jobs);
  const generatedAt = new Date().toISOString();
  const qs = periodQuery(period);

  const head = [
    "ช่าง", "วันทำงาน", "ส-อา", "วันหยุด/ลา*", "งาน", "เสร็จ", "หัวหน้า/ผู้ช่วย", "CM/PM", "ชั่วโมง", "รับ/ปฏิเสธ",
  ];

  return (
    <div className="pb-4">
      <ReportPrintStyles />
      <Link
        href="/technicians"
        className="mb-4 inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground print:hidden"
      >
        <ArrowLeft className="h-4 w-4" /> กลับไปกองช่าง
      </Link>
      <div className="print:hidden">
        <PageHeader title="รายงานการทำงานช่าง" subtitle={`${periodLabel(period)} · เบิกเบี้ยเลี้ยงและประเมินผล`}>
          <ExportButtons
            files={[
              {
                label: "Excel สรุปรายคน",
                filename: `สรุปการทำงานช่าง_${periodSlug(period)}.csv`,
                rows: teamSummaryCsv(reports, period),
              },
              {
                label: "Excel รายละเอียดงาน",
                filename: `รายละเอียดงานช่าง_${periodSlug(period)}.csv`,
                rows: teamDetailCsv(reports, period),
              },
            ]}
          />
        </PageHeader>
      </div>
      <PeriodBar key={qs} period={period} basePath="/technicians/report" today={today} />

      <div className={cn("work-report", sarabun.className)}>
        <div className="mb-3 hidden print:block">
          <div className="text-base font-bold">สรุปการทำงานช่าง</div>
          <div>
            {periodLabel(period)} ({dmy(period.from)} ถึง {dmy(period.to)}) · ออกรายงาน {fmtDateTime(generatedAt)}
          </div>
        </div>
        <div className="overflow-x-auto rounded-lg border border-border bg-card print:overflow-visible">
          <table className="w-full text-sm">
            <thead className="border-b border-border text-left text-xs text-muted-foreground">
              <tr>
                {head.map((h, i) => (
                  <th key={h} className={cn("whitespace-nowrap px-3 py-2 font-medium", i > 0 && "text-right")}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {reports.map(({ tech: t, summary: s }) => (
                <tr key={t.id} className="border-b border-border last:border-0 hover:bg-muted/30">
                  <td className="whitespace-nowrap px-3 py-2">
                    <Link
                      href={`/technicians/${t.id}/report?${qs}`}
                      className="font-medium hover:text-primary hover:underline"
                    >
                      {t.name}
                    </Link>
                    {t.nickname ? <span className="ml-1 text-muted-foreground">({t.nickname})</span> : null}
                    {!t.active ? <span className="ml-1 text-xs text-muted-foreground">· ไม่ใช้งาน</span> : null}
                  </td>
                  <td className="px-3 py-2 text-right font-semibold">{s.daysWorked}</td>
                  <td className="px-3 py-2 text-right">{s.weekendDaysWorked || "—"}</td>
                  <td className="px-3 py-2 text-right">
                    {s.dayOffDaysWorked || "—"}
                    <span className="text-muted-foreground"> / {s.daysOff}</span>
                  </td>
                  <td className="px-3 py-2 text-right font-semibold">{s.jobs}</td>
                  <td className="px-3 py-2 text-right">{s.completed}</td>
                  <td className="px-3 py-2 text-right">
                    {s.lead} / {s.helper}
                  </td>
                  <td className="px-3 py-2 text-right">
                    {s.cm} / {s.pm}
                  </td>
                  <td className="px-3 py-2 text-right">
                    {fmtMinutes(s.minutes) || "—"}
                    {s.suspectTimeJobs ? (
                      <span className="ml-1 text-xs text-warning" title={`มีงานช่วงเวลาเกิน ${MAX_JOB_HOURS} ชม. ยังไม่นับรวม รอตรวจสอบ`}>
                        !
                      </span>
                    ) : null}
                  </td>
                  <td className="px-3 py-2 text-right">
                    {s.accepted} / <span className={s.declined ? "text-destructive" : undefined}>{s.declined}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-3 text-xs text-muted-foreground">
          * ทำงานในวันหยุด/ลา / จำนวนวันหยุด/ลาในช่วงนี้ (ตามปฏิทินช่าง) · นับวันตามเวลาเริ่มงานจริง ถ้าไม่ได้บันทึกใช้วันนัดหมาย ·
          ไม่รวมงานที่ยกเลิก · งานที่เป็นผู้ช่วยนับให้ทุกคนในทีม · คลิกชื่อเพื่อดูรายงานรายวัน
        </p>
      </div>
    </div>
  );
}
