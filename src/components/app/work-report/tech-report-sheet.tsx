import Link from "next/link";
import { CalendarX2 } from "lucide-react";
import type { TechReport } from "@/lib/work-report";
import { LONG_JOB_NOTE, MAX_JOB_HOURS, TH_WEEKDAYS_SHORT, dmy, fmtMinutes, periodLabel, weekday, type Period } from "@/lib/report-period";
import { fmtDateTime, fmtTime } from "@/lib/format";
import { statusMeta, woCode } from "@/app/(app)/work-orders/constants";
import type { WorkOrderStatus } from "@/lib/database.types";
import { sarabun } from "@/app/(app)/work-orders/[id]/print-styles";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { finishText, roleLabel, techName } from "./csv";

/** A4 upright, and the app's own colours left behind when it goes to paper. */
export function ReportPrintStyles() {
  return (
    <style>{`
      @page { size: A4 portrait; margin: 10mm; }
      @media print {
        html, body { background: #fff !important; }
        .work-report, .work-report * { color: #000 !important; border-color: #999 !important; box-shadow: none !important; }
        .work-report { font-size: 10.5px; }
        .work-report tr { break-inside: avoid; }
      }
    `}</style>
  );
}

/**
 * One technician's period on one document: the totals an allowance claim and
 * an evaluation are read from, then every day they worked and every job on it,
 * then lines to sign. The same component on screen and on paper.
 */
export function TechReportSheet({
  report,
  period,
  generatedAt,
  linkHelperJobs = true,
}: {
  report: TechReport;
  period: Period;
  generatedAt: string;
  /** A field technician cannot open a job that is not theirs — no link to a 404. */
  linkHelperJobs?: boolean;
}) {
  const s = report.summary;
  const tiles: { label: string; value: string | number; note?: string }[] = [
    { label: "วันทำงาน", value: s.daysWorked, note: s.weekendDaysWorked ? `เสาร์-อาทิตย์ ${s.weekendDaysWorked} วัน` : undefined },
    { label: "งานทั้งหมด", value: s.jobs, note: `เสร็จ ${s.completed} · ค้าง ${s.unfinished}` },
    { label: "ชั่วโมงทำงานรวม", value: fmtMinutes(s.minutes) || "0:00", note: `มีเวลาครบ ${s.timedJobs}/${s.jobs} งาน${s.overnightJobs ? ` · ข้ามวัน ${s.overnightJobs}` : ""}` },
    { label: "หัวหน้างาน / ผู้ช่วย", value: `${s.lead} / ${s.helper}` },
    { label: "CM / PM", value: `${s.cm} / ${s.pm}`, note: s.urgent ? `งานด่วน ${s.urgent}` : undefined },
    { label: "ทำงานในวันหยุด/ลา", value: s.dayOffDaysWorked, note: `วันหยุด/ลาในช่วงนี้ ${s.daysOff} วัน` },
    { label: "รับงาน / ปฏิเสธ", value: `${s.accepted} / ${s.declined}` },
    ...(s.km != null ? [{ label: "ระยะทางรวม", value: `${s.km.toLocaleString("th-TH")} กม.` }] : []),
  ];

  return (
    <div className={cn("work-report", sarabun.className)}>
      {/* Paper only: the screen already says all this in the page header. */}
      <div className="mb-3 hidden print:block">
        <div className="text-base font-bold">รายงานการทำงานช่าง (เบิกเบี้ยเลี้ยง / ประเมินผล)</div>
        <div>
          ช่าง: <b>{techName(report.tech)}</b> · ช่วงเวลา: <b>{periodLabel(period)}</b> ({dmy(period.from)} ถึง{" "}
          {dmy(period.to)}) · ออกรายงาน {fmtDateTime(generatedAt)}
        </div>
      </div>

      <div className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-4 print:grid-cols-4 print:gap-1">
        {tiles.map((t) => (
          <div key={t.label} className="rounded-lg border border-border bg-card p-3 shadow-sm print:rounded-none print:p-1.5">
            <div className="text-xs text-muted-foreground">{t.label}</div>
            <div className="mt-0.5 text-xl font-bold print:text-sm">{t.value}</div>
            {t.note ? <div className="text-xs text-muted-foreground">{t.note}</div> : null}
          </div>
        ))}
      </div>

      {report.days.length === 0 ? (
        <div className="flex flex-col items-center rounded-lg border border-dashed border-border p-10 text-center text-sm text-muted-foreground">
          <CalendarX2 className="mb-2 h-8 w-8" />
          ไม่มีงานในช่วงนี้
        </div>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-border bg-card print:overflow-visible print:rounded-none">
          <table className="w-full text-sm print:text-[10.5px]">
            <thead className="border-b border-border text-left text-xs text-muted-foreground">
              <tr>
                <th className="px-3 py-2 font-medium">เลขที่งาน / งาน</th>
                <th className="px-3 py-2 font-medium">ลูกค้า / สถานที่</th>
                <th className="px-3 py-2 font-medium">บทบาท</th>
                <th className="whitespace-nowrap px-3 py-2 font-medium">เวลา</th>
                <th className="px-3 py-2 text-right font-medium">ชม.</th>
                <th className="px-3 py-2 font-medium">สถานะ</th>
              </tr>
            </thead>
            {report.days.map((d) => (
              <tbody key={d.day} className="border-b border-border last:border-0">
                <tr className="bg-muted/50 print:bg-transparent">
                  <td colSpan={4} className="px-3 py-1.5 font-semibold">
                    {TH_WEEKDAYS_SHORT[weekday(d.day)]} {dmy(d.day)}
                    {d.weekend ? <span className="ml-2 text-xs font-normal text-muted-foreground">เสาร์-อาทิตย์</span> : null}
                    {d.dayOff ? (
                      <Badge tone="warning" className="ml-2">
                        {d.dayOff}
                      </Badge>
                    ) : null}
                  </td>
                  <td className="px-3 py-1.5 text-right font-semibold">{fmtMinutes(d.minutes)}</td>
                  <td className="px-3 py-1.5 text-xs text-muted-foreground">{d.jobs.length} งาน</td>
                </tr>
                {d.jobs.map((j) => (
                  <tr key={j.id} className="align-top">
                    <td className="px-3 py-2">
                      {j.role === "lead" || linkHelperJobs ? (
                        <Link href={`/work-orders/${j.id}`} className="font-medium hover:text-primary hover:underline">
                          {woCode(j)}
                        </Link>
                      ) : (
                        <span className="font-medium">{woCode(j)}</span>
                      )}
                      {j.urgent ? <Badge tone="danger" className="ml-1.5">ด่วน</Badge> : null}
                      <div className="text-muted-foreground">
                        {j.jobClass ? `${j.jobClass} · ` : ""}
                        {j.title}
                      </div>
                    </td>
                    <td className="px-3 py-2">
                      <div>{j.company ?? "—"}</div>
                      {j.site ? <div className="text-muted-foreground">{j.site}</div> : null}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2">
                      {roleLabel(j.role)}
                      {j.others.length ? (
                        <div className="text-xs text-muted-foreground">กับ {j.others.join(", ")}</div>
                      ) : null}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2">
                      {j.startedAt ? (
                        `${fmtTime(j.startedAt)}–${finishText(j) || "?"}`
                      ) : (
                        <span className="text-muted-foreground">นัด {fmtTime(j.scheduledStart)}</span>
                      )}
                      {j.km != null ? <div className="text-xs text-muted-foreground">{j.km} กม.</div> : null}
                    </td>
                    <td className="px-3 py-2 text-right">
                      {j.suspectTime ? (
                        <span className="whitespace-nowrap text-xs text-warning" title={LONG_JOB_NOTE}>
                          รอตรวจสอบ
                        </span>
                      ) : (
                        fmtMinutes(j.minutes) || <span className="text-muted-foreground">—</span>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2">
                      {statusMeta(j.status as WorkOrderStatus).label}
                    </td>
                  </tr>
                ))}
              </tbody>
            ))}
          </table>
        </div>
      )}

      <p className="mt-3 text-xs text-muted-foreground">
        นับวันตามเวลาเริ่มงานจริง ถ้าไม่ได้บันทึกใช้วันนัดหมาย · ไม่รวมงานที่ยกเลิก · ชั่วโมงนับเฉพาะงานที่บันทึกเวลาเริ่มและเสร็จ งานที่เวลาซ้อนกันนับครั้งเดียว
        {s.suspectTimeJobs ? ` · ${s.suspectTimeJobs} งานช่วงเวลาเกิน ${MAX_JOB_HOURS} ชม. ยังไม่นับรวม รอตรวจสอบ` : ""}
        {" "}· จำนวนเงินเบี้ยเลี้ยงคิดตามอัตราของบริษัท
      </p>

      {/* Lines to sign — on paper only. */}
      <div className="mt-10 hidden grid-cols-3 gap-6 text-center print:grid">
        {["ผู้รายงาน (ช่าง)", "ผู้ตรวจสอบ", "ผู้อนุมัติ"].map((who) => (
          <div key={who}>
            <div className="mx-auto mb-1 h-8 w-4/5 border-b border-black" />
            <div>{who}</div>
            <div className="mt-2">วันที่ ......../......../............</div>
          </div>
        ))}
      </div>
    </div>
  );
}
