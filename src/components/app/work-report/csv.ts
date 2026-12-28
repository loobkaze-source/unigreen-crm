/**
 * The work report as spreadsheet rows — built on the server from the same
 * report the page shows, handed to the download button as plain strings.
 *
 * CSV rather than .xlsx: it opens in Excel with nothing installed, and with a
 * byte-order mark Excel reads the Thai as Thai. Hours are decimal (7.50, not
 * 7:30) so a column can be summed or multiplied by a rate straight away.
 */

import type { ReportJob, ReportSummary, TechReport } from "@/lib/work-report";
import { LONG_JOB_NOTE, TH_WEEKDAYS_SHORT, daysBetween, dmy, periodLabel, weekday, type Period } from "@/lib/report-period";
import { bangkokDay, fmtDateTime, fmtTime } from "@/lib/format";
import { jobClassesShort, statusMeta, woCode } from "@/app/(app)/work-orders/constants";
import type { WorkOrderStatus } from "@/lib/database.types";

export type Cell = string | number | null;

const hours = (m: number | null) => (m == null ? null : Math.round((m / 60) * 100) / 100);
export const techName = (t: { name: string; nickname: string | null }) =>
  t.nickname ? `${t.name} (${t.nickname})` : t.name;
/** The finish time, and how many days later when it is not the day the job started on. */
export function finishText(j: ReportJob): string {
  const t = fmtTime(j.finishedAt);
  if (!t || !j.startedAt) return t;
  const later = daysBetween(bangkokDay(j.startedAt), bangkokDay(j.finishedAt));
  return later > 0 ? `${t} (+${later} วัน)` : t;
}

export const roleLabel = (r: ReportJob["role"]) => (r === "lead" ? "หัวหน้างาน" : "ผู้ช่วย");

const JOB_HEAD = [
  "วันที่", "วัน", "วันหยุด/ลา", "เลขที่งาน", "งาน", "ลูกค้า", "สถานที่", "CM/PM/ติดตั้ง/อื่นๆ", "สถานะ",
  "บทบาท", "ด่วน", "นัดหมาย", "เริ่มงาน", "เสร็จงาน", "ชั่วโมง", "หมายเหตุเวลา", "ระยะทาง (กม.)", "ทำร่วมกับ",
];

function jobCells(j: ReportJob, dayOff: string | null): Cell[] {
  return [
    dmy(j.day),
    TH_WEEKDAYS_SHORT[weekday(j.day)],
    dayOff ?? "",
    woCode(j),
    j.title,
    j.company ?? "",
    j.site ?? "",
    jobClassesShort(j.jobClasses),
    statusMeta(j.status as WorkOrderStatus).label,
    roleLabel(j.role),
    j.urgent ? "ด่วน" : "",
    fmtDateTime(j.scheduledStart),
    fmtTime(j.startedAt),
    finishText(j),
    hours(j.minutes),
    j.suspectTime
      ? LONG_JOB_NOTE
      : j.minutes == null
        ? "ไม่มีเวลาเริ่ม/เสร็จ"
        : "",
    j.km,
    j.others.join(", "),
  ];
}

const SUMMARY_HEAD = [
  "วันทำงาน", "วันเสาร์-อาทิตย์ที่ทำงาน", "ทำงานในวันหยุด/ลา", "วันหยุด/ลาในช่วง",
  "งานทั้งหมด", "เสร็จแล้ว", "ยังไม่เสร็จ", "หัวหน้างาน", "ผู้ช่วย", "CM", "PM", "งานด่วน",
  "ชั่วโมงรวม (เวลาซ้อนนับครั้งเดียว)", "งานที่มีเวลาครบ", "งานข้ามวัน", "งานเกิน 12 ชม. รอตรวจสอบ", "ระยะทางรวม (กม.)", "รับงาน", "ปฏิเสธงาน",
];

function summaryCells(s: ReportSummary): Cell[] {
  return [
    s.daysWorked, s.weekendDaysWorked, s.dayOffDaysWorked, s.daysOff,
    s.jobs, s.completed, s.unfinished, s.lead, s.helper, s.cm, s.pm, s.urgent,
    hours(s.minutes), `${s.timedJobs}/${s.jobs}`, s.overnightJobs, s.suspectTimeJobs, s.km, s.accepted, s.declined,
  ];
}

/** One technician: who and when on top, their totals, then every job. */
export function techReportCsv(r: TechReport, period: Period, generatedAt: string): Cell[][] {
  return [
    ["รายงานการทำงานช่าง (เบิกเบี้ยเลี้ยง / ประเมินผล)"],
    ["ช่าง", techName(r.tech)],
    ["ช่วงเวลา", periodLabel(period), `${dmy(period.from)} ถึง ${dmy(period.to)}`],
    ["ออกรายงานเมื่อ", fmtDateTime(generatedAt)],
    [],
    SUMMARY_HEAD,
    summaryCells(r.summary),
    [],
    JOB_HEAD,
    ...r.days.flatMap((d) => d.jobs.map((j) => jobCells(j, d.dayOff))),
  ];
}

/** Everyone's totals, one line each. */
export function teamSummaryCsv(reports: TechReport[], period: Period): Cell[][] {
  return [
    ["สรุปการทำงานช่าง", periodLabel(period), `${dmy(period.from)} ถึง ${dmy(period.to)}`],
    [],
    ["ช่าง", ...SUMMARY_HEAD],
    ...reports.map((r) => [techName(r.tech), ...summaryCells(r.summary)]),
  ];
}

/** Every job of everyone, one line each, with whose line it is in front. */
export function teamDetailCsv(reports: TechReport[], period: Period): Cell[][] {
  return [
    ["รายละเอียดงานช่าง", periodLabel(period), `${dmy(period.from)} ถึง ${dmy(period.to)}`],
    [],
    ["ช่าง", ...JOB_HEAD],
    ...reports.flatMap((r) =>
      r.days.flatMap((d) => d.jobs.map((j) => [techName(r.tech), ...jobCells(j, d.dayOff)]))
    ),
  ];
}

/** Rows → CSV text, with the BOM Excel needs to read UTF-8. */
export function toCsv(rows: Cell[][]): string {
  const cell = (v: Cell) => {
    if (v == null) return "";
    if (typeof v === "number") return String(v);
    // A cell starting = + - @ is run as a formula by Excel; a typed job title must not be.
    const s = /^[=+\-@]/.test(v) ? `'${v}` : v;
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return "﻿" + rows.map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n";
}
