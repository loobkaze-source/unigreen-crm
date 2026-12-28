import type {
  WorkOrderPriority,
  WorkOrderStatus,
  WorkOrderType,
} from "@/lib/database.types";

type Tone = "default" | "primary" | "success" | "warning" | "danger" | "info" | "violet" | "muted";

/**
 * The system the job is on. Not the shape of the visit — CM/PM says whether it
 * is corrective, and the six ticks on the service report say what was done.
 *
 * The values are slugs so a label can be reworded without touching a single
 * stored row; add to the list to offer another machine.
 */
export const WO_TYPES: { value: WorkOrderType; label: string }[] = [
  { value: "atg", label: "ATG" },
  { value: "vru", label: "VRU" },
  { value: "hanging_part", label: "Hanging Part" },
  { value: "submersible_pump", label: "Submersible Pump" },
  { value: "diaphragm_pump", label: "Diaphragm Pump" },
  { value: "air_compressor", label: "Air Compressor" },
  { value: "double_wall_pipe", label: "Double-Wall Pipe" },
  { value: "double_wall_tank", label: "Double-Wall Tank" },
  { value: "dispenser", label: "Dispenser" },
  { value: "pos", label: "POS" },
  { value: "electrical", label: "Electrical" },
  { value: "water_pump", label: "Water Pump" },
  { value: "pv", label: "PV" },
  { value: "ev", label: "EV" },
];

/**
 * WO_TYPES as picker options, plus the value a record already holds when the
 * list no longer has it. Without that extra entry the picker would show the
 * field as empty while the record still carries the old value. Shared by the
 * work-order form and the case forms, which pick from the same list.
 */
export const woTypeOptions = (current?: string | null) => [
  ...(current && !WO_TYPES.some((t) => t.value === current)
    ? [{ value: current, label: `${current} (ค่าเดิม)` }]
    : []),
  ...WO_TYPES,
];

/** True when `v` is one of the listed job types (not a legacy value). */
export const isWoType = (v: string | null | undefined) =>
  !!v && WO_TYPES.some((t) => t.value === v);

/** What a job opened before this list existed still shows. */
export const DEFAULT_WO_TYPE: WorkOrderType = "atg";

export const WO_STATUSES: { value: WorkOrderStatus; label: string; tone: Tone }[] = [
  { value: "new", label: "ใหม่", tone: "muted" },
  { value: "scheduled", label: "นัดหมายแล้ว", tone: "info" },
  // Turned down by its technician: waiting for the dispatcher to find another.
  { value: "declined", label: "ปฏิเสธงาน", tone: "danger" },
  { value: "in_progress", label: "กำลังดำเนินการ", tone: "info" },
  { value: "on_hold", label: "พักไว้", tone: "default" },
  // Closed by the technician, waiting for an admin to sign it off.
  { value: "review", label: "ตรวจสอบ", tone: "primary" },
  { value: "completed", label: "เสร็จสิ้น", tone: "success" },
  { value: "cancelled", label: "ยกเลิก", tone: "danger" },
];

/** Before work starts: the only time a technician can turn a job down. */
export const DECLINABLE_STATUSES: readonly string[] = ["new", "scheduled", "on_hold"];

export const WO_PRIORITIES: { value: WorkOrderPriority; label: string; tone: Tone }[] = [
  { value: "low", label: "ต่ำ", tone: "muted" },
  { value: "normal", label: "ปกติ", tone: "default" },
  { value: "high", label: "สูง", tone: "warning" },
  { value: "urgent", label: "ด่วน", tone: "danger" },
];

export const WO_JOB_CLASS = [
  { value: "CM", label: "CM (ซ่อมแก้ไข)", short: "CM" },
  { value: "PM", label: "PM (บำรุงรักษาเชิงป้องกัน)", short: "PM" },
  { value: "INSTALL", label: "งานติดตั้ง", short: "ติดตั้ง" },
  { value: "TESTING", label: "Testing", short: "Testing" },
  { value: "COMMISSIONING", label: "Commissioning", short: "Commissioning" },
  { value: "CALIBRATION", label: "Calibration", short: "Calibration" },
] as const;

export const WO_BILLING = [
  { value: "warranty", label: "อยู่ในประกัน", tone: "violet" as Tone },
  { value: "contract", label: "สัญญาบำรุงรักษา", tone: "info" as Tone },
  { value: "paid", label: "มีค่าซ่อม", tone: "success" as Tone, emoji: "💵" },
] as const;

/**
 * ข้อ 9–14 ในใบรายงานการซ่อม, in the order they are printed on it, so the card
 * reads the same way round as the paper the technicians already know.
 */
export const WO_WORK_KINDS = [
  { value: "installation", label: "งานติดตั้ง" },
  { value: "repair", label: "งานซ่อม" },
  { value: "cmn", label: "ตรวจเช็คการทำงาน (CMN)" },
  { value: "calibrate", label: "ตรวจความเที่ยงตรง" },
  { value: "relocate", label: "ย้ายอุปกรณ์" },
  { value: "pm", label: "ซ่อมบำรุง (P.M.)" },
] as const;

export const workKindLabel = (v: string) =>
  WO_WORK_KINDS.find((x) => x.value === v)?.label ?? v;

export const jobClassLabel = (v: string) =>
  WO_JOB_CLASS.find((x) => x.value === v)?.label ?? v;
/** All of a job's classes on one tight line or in a report column. */
export const jobClassesShort = (vs: readonly string[]) =>
  vs.map((v) => WO_JOB_CLASS.find((x) => x.value === v)?.short ?? v).join(" + ");
export const billingMeta = (v: string | null) =>
  WO_BILLING.find((x) => x.value === v);
/** A charge as its badge reads: มีค่าซ่อม carries a banknote so it is seen at a glance. */
export const billingBadgeText = (v: string | null) => {
  const b = billingMeta(v);
  if (!b) return "";
  return "emoji" in b ? `${b.emoji} ${b.label}` : b.label;
};

export const typeLabel = (v: WorkOrderType) =>
  WO_TYPES.find((x) => x.value === v)?.label ?? v;
export const statusMeta = (v: WorkOrderStatus) =>
  WO_STATUSES.find((x) => x.value === v) ?? WO_STATUSES[0];
export const priorityMeta = (v: WorkOrderPriority) =>
  WO_PRIORITIES.find((x) => x.value === v) ?? WO_PRIORITIES[1];

/**
 * What a job is called.
 *
 * One raised against a case takes the case's number and which visit it is —
 * SER-0826-00001-01 — because that is the number on the report the customer
 * signs, and the number they quote back when they ring. WO-0001 is what is
 * left for a job with no case to derive one from.
 */
export const woCode = (
  w: { number: number | null; report_no: string | null } | number | null
) => {
  if (w !== null && typeof w === "object") {
    return w.report_no?.trim() || serial(w.number);
  }
  return serial(w);
};

const serial = (n: number | null) =>
  n == null ? "WO-—" : `WO-${String(n).padStart(4, "0")}`;

/**
 * หาช่าง: a job still waiting to be worked whose technician has not pressed
 * รับงาน — none given yet, one given who has not answered, or one who turned
 * it down. Read from accepted_at, not stored, so it ends the moment someone
 * accepts and comes back if the job is handed to someone else.
 */
const SEEKING_STATUSES: readonly string[] = ["new", "scheduled", "on_hold", "declined"];
export const SEEKING = { label: "หาช่าง", tone: "warning" as Tone };
export const seekingTech = (w: { status: string; accepted_at: string | null }) =>
  SEEKING_STATUSES.includes(w.status) && !w.accepted_at;

/**
 * An admin or dispatcher pressed รับงาน for the technician: whoever pressed is
 * not the login the job's technician uses.
 */
export const acceptedForTech = (
  w: { accepted_at: string | null; accepted_by: string | null },
  techUserId: string | null | undefined
) => !!w.accepted_at && !!w.accepted_by && w.accepted_by !== techUserId;

/** Work finished on site: closed by the technician, whether or not signed off yet. */
export const WORK_DONE: readonly WorkOrderStatus[] = ["review", "completed"];
