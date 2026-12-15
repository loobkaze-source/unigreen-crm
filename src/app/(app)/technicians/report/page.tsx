import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { requireFullAccess } from "@/lib/page-access";
import { bangkokDay, fmtDateTime } from "@/lib/format";
import { MAX_JOB_HOURS, dmy, fmtMinutes, parsePeriod, periodLabel, periodQuery, periodSlug } from "@/lib/report-period";
import { buildTechReport, loadPeriodData } from "@/lib/work-report";
import { PageHeader } from "@/components/app/page-header";
import { Badge } from "@/components/ui/badge";
import { ListCard } from "@/components/ui/data-table";
import { PeriodBar } from "@/components/app/work-report/period-bar";
import { ExportButtons } from "@/components/app/work-report/export-buttons";
import { ReportPrintStyles } from "@/components/app/work-report/tech-report-sheet";
import { teamDetailCsv, teamSummaryCsv } from "@/components/app/work-report/csv";
import { sarabun } from "@/app/(app)/work-orders/[id]/print-styles";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "สรุปการทำงานช่าง" };

/**
 * The name column stays put while the figures scroll under it: between a
 * tablet and a wide laptop the ten columns are wider than the page. On screen
 * only — on paper nothing scrolls, and the cell is the plain one it always was.
 */
const NAME_COLUMN = "sticky left-0 bg-card print:static print:bg-transparent";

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
        // A line of text for a mouse; under a thumb a full-height target, with
        // the margin below it given up to that height.
        className="-ml-1 mb-4 inline-flex items-center gap-2 rounded-md px-1 text-sm text-muted-foreground transition-colors hover:text-foreground active:bg-muted/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring print:hidden pointer-coarse:mb-1.5 pointer-coarse:min-h-(--control-h)"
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
        {/*
          A phone's screen only. The table below is ten columns, some 840px
          before the last of them is on screen, so under md each person is a
          card that opens their report. Paper never sees this: it is
          print:hidden, and the table is print:block whatever the width.
          The two say the same things, so a change to one belongs in the other.
        */}
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 md:hidden print:hidden">
          {reports.length === 0 ? (
            <p className="col-span-full rounded-lg border border-dashed border-border px-4 py-8 text-center text-sm text-muted-foreground">
              ไม่มีช่างในช่วงนี้
            </p>
          ) : null}
          {reports.map(({ tech: t, summary: s }) => (
            <ListCard
              key={t.id}
              href={`/technicians/${t.id}/report?${qs}`}
              title={
                <>
                  {t.name}
                  {t.nickname ? (
                    <span className="font-normal text-muted-foreground"> ({t.nickname})</span>
                  ) : null}
                </>
              }
              badges={t.active ? undefined : <Badge tone="muted">ไม่ใช้งาน</Badge>}
              meta={
                <>
                  <span className="my-1 grid grid-cols-3 gap-2">
                    {[
                      { label: "วันทำงาน", value: s.daysWorked },
                      { label: "งาน", value: s.jobs },
                      { label: "ชั่วโมง", value: fmtMinutes(s.minutes) || "—" },
                    ].map((f) => (
                      <span key={f.label} className="block min-w-0">
                        <span className="block truncate">{f.label}</span>
                        <span className="block whitespace-nowrap text-base font-semibold tabular-nums text-foreground">
                          {f.value}
                        </span>
                      </span>
                    ))}
                  </span>
                  <span>
                    ส-อา {s.weekendDaysWorked || "—"} · วันหยุด/ลา* {s.dayOffDaysWorked || "—"} / {s.daysOff}
                  </span>
                  <span>
                    เสร็จ {s.completed} · หัวหน้า/ผู้ช่วย {s.lead} / {s.helper} · CM/PM {s.cm} / {s.pm}
                  </span>
                  <span>
                    รับ/ปฏิเสธ {s.accepted} /{" "}
                    <span className={s.declined ? "text-destructive" : undefined}>{s.declined}</span>
                  </span>
                  {s.suspectTimeJobs ? (
                    <span className="text-warning">
                      มีงานช่วงเวลาเกิน {MAX_JOB_HOURS} ชม. ยังไม่นับรวม รอตรวจสอบ
                    </span>
                  ) : null}
                </>
              }
            />
          ))}
        </div>

        <div className="hidden overflow-x-auto rounded-lg border border-border bg-card md:block print:block print:overflow-visible">
          <table className="w-full text-sm">
            <thead className="border-b border-border text-left text-xs text-muted-foreground">
              <tr>
                {head.map((h, i) => (
                  <th
                    key={h}
                    className={cn(
                      "whitespace-nowrap px-3 py-2 font-medium",
                      i > 0 ? "text-right" : NAME_COLUMN
                    )}
                  >
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {reports.map(({ tech: t, summary: s }) => (
                <tr key={t.id} className="group border-b border-border last:border-0 hover:bg-muted/30">
                  <td
                    className={cn(
                      "whitespace-nowrap px-3 py-2",
                      NAME_COLUMN,
                      // The row's own hover tint, made opaque: a see-through
                      // one would show the figures sliding underneath.
                      "group-hover:bg-[color-mix(in_oklab,var(--muted)_30%,var(--card))]"
                    )}
                  >
                    <Link
                      href={`/technicians/${t.id}/report?${qs}`}
                      // A tablet gets this table too: there the target is the
                      // row's height, as an unseen margin that moves nothing.
                      className="relative rounded-sm font-medium hover:text-primary hover:underline active:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:after:absolute pointer-coarse:after:inset-x-0 pointer-coarse:after:-inset-y-2"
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
