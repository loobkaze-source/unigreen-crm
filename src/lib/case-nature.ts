/**
 * What a case was opened for: something broke, a routine visit, or an
 * installation.
 *
 * No column says. The annual tank and VRU tests were imported as cases like
 * any other, their jobs marked CM, and counted as breakdowns they make "Tank
 * Calibration" one of the machines that fails most. So it is read off the
 * subject, and off the job's class where that says the visit was not CM.
 *
 * Whatever is not clearly something else is a repair. Pure, no imports.
 */
export type CaseNature = "repair" | "routine" | "install";

export const CASE_NATURES: { value: CaseNature; label: string }[] = [
  { value: "repair", label: "แจ้งซ่อม" },
  { value: "routine", label: "เทส / PM / สำรวจ / ส่งมอบ" },
  { value: "install", label: "ติดตั้ง / ย้าย" },
];

// _SR_ and _CM_ are the customer's own codes for a service request. ชํารุด is
// ชำรุด typed with a separate nikhahit, as pasted e-mails have it.
const REPAIR = /ซ่อม|แก้ไข|ชำรุด|ชํารุด|เปลี่ยน|เปลียน|alarm|รั่ว|_(SR|CM)_|WF_UN/i;
const INSTALL = /ติดตั้ง|ย้าย/;
const ROUTINE =
  /\btest|เทส|ทดสอบ|calib|คาลิ|สอบเทียบ|re ?scan|survey|สำรวจ|อบรม|สาธิต|hand ?over|kick ?off|ส่งงาน|_SP_Project|tank vru 20\d\d|(^|[·,]\s*)pm\b/i;

export function caseNature(c: {
  subject: string | null;
  /** The kinds of machine on the case. */
  kinds: string[];
  /** The classes of every job on it: CM, PM, INSTALL… */
  jobClasses: string[];
}): CaseNature {
  const subject = c.subject ?? "";
  if (REPAIR.test(subject)) return "repair";
  // Before INSTALL: a survey ahead of an installation is still only a survey.
  if (ROUTINE.test(subject)) return "routine";
  if (INSTALL.test(subject)) return "install";
  if (c.jobClasses.length && !c.jobClasses.includes("CM"))
    return c.jobClasses.includes("INSTALL") ? "install" : "routine";
  // Calibrating a tank is a service, not a machine that can break.
  if (c.kinds.length && c.kinds.every((k) => k === "Tank Calibration")) return "routine";
  return "repair";
}
