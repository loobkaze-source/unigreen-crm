import { SERVICE_BOARDS, type ServiceBoardValue } from "@/lib/departments";
import type { CaseStatus } from "@/lib/database.types";
import { WO_TYPES } from "../work-orders/constants";

/** Case statuses with the labels and badge tones every view shows them in. */
export const CASE_STATUS: {
  value: CaseStatus;
  label: string;
  tone: "default" | "primary" | "info" | "warning" | "success" | "muted";
}[] = [
  { value: "open", label: "เปิด", tone: "info" },
  { value: "in_progress", label: "กำลังดำเนินการ", tone: "info" },
  // Waiting on something outside the team (a part, the customer). Same label
  // and tone as a job on hold.
  { value: "on_hold", label: "พักไว้", tone: "default" },
  // Every job on it is signed off (เสร็จสิ้น); waiting for someone to close it.
  { value: "review", label: "ตรวจสอบ", tone: "primary" },
  { value: "closed", label: "ปิดแล้ว", tone: "success" },
  // A Shell case closed with a job marked มีค่าซ่อม and no quotation yet. It
  // cannot go on to วางบิล without one.
  { value: "quoting", label: "ทำใบเสนอราคา", tone: "warning" },
  // Closed with a job marked มีค่าซ่อม: the customer has yet to pay. Closing
  // such a case lands here by itself, once it has any quotation it needs.
  { value: "billing", label: "วางบิล", tone: "warning" },
  // Accounting has recorded the payment.
  { value: "settled", label: "ชำระแล้ว", tone: "success" },
];
export const caseStatusMeta = (s: CaseStatus) =>
  CASE_STATUS.find((x) => x.value === s) ?? CASE_STATUS[0];

/**
 * What a case is about: one of the systems a job can be on, or a whole project.
 * A project covers several systems, so it is not a job's type: a job raised
 * from such a case has its own system picked on the form.
 */
export const CASE_TYPES: { value: string; label: string }[] = [
  ...WO_TYPES,
  { value: "project", label: "Project" },
];
export const caseTypeLabel = (v: string) =>
  CASE_TYPES.find((x) => x.value === v)?.label ?? v;
/** CASE_TYPES as picker options, plus a value the case holds that is no longer listed. */
export const caseTypeOptions = (current?: string | null) => [
  ...(current && !CASE_TYPES.some((t) => t.value === current)
    ? [{ value: current, label: `${current} (ค่าเดิม)` }]
    : []),
  ...CASE_TYPES,
];

/**
 * The department that owns a case and begins its code: SER-0826-00001.
 *
 * Deliberately the same list as the Service Boards — a case opened by SER is
 * worked on SER's board, and two lists that have to agree are one list.
 */
export const CASE_DEPTS = SERVICE_BOARDS.map((b) => b.value);
export type CaseDept = ServiceBoardValue;
export const DEFAULT_CASE_DEPT: CaseDept = "SER";
