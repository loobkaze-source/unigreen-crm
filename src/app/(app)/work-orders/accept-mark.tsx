import { Check, Hourglass } from "lucide-react";
import { seekingTech } from "./constants";

/**
 * After a job's technician: a green tick once they have pressed รับงาน, an
 * amber hourglass while the job is หาช่าง (given and not yet answered, turned
 * down, or not given yet). Pointing at either says which.
 */
export function AcceptMark({
  w,
  named,
}: {
  w: { status: string; accepted_at: string | null };
  /** A technician's name is shown before it: the tick needs one to belong to. */
  named: boolean;
}) {
  if (named && w.accepted_at) {
    return (
      <Check
        className="ml-1 inline-block h-4 w-4 align-[-3px] text-green-600 dark:text-green-400"
        strokeWidth={3}
        role="img"
        aria-label="ช่างรับงานแล้ว"
      >
        <title>ช่างรับงานแล้ว</title>
      </Check>
    );
  }
  if (!seekingTech(w)) return null;
  const why =
    w.status === "declined" ? "ช่างปฏิเสธงาน" : named ? "รอช่างกดรับงาน" : "ยังไม่มอบหมายช่าง";
  return (
    <Hourglass
      className="ml-1 inline-block h-4 w-4 align-[-3px] text-amber-600 dark:text-amber-400"
      strokeWidth={2.5}
      role="img"
      aria-label={why}
    >
      <title>{why}</title>
    </Hourglass>
  );
}
