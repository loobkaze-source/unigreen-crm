import { Check, Hourglass } from "lucide-react";
import { seekingTech } from "./constants";

/**
 * After a job's technician: a green tick once the job is accepted (by them, or
 * by an admin or dispatcher for them), an amber hourglass while the job is
 * หาช่าง (given and not yet answered, turned down, or not given yet).
 * Accepted for them, 🎧 follows the tick. Pointing at any says which.
 */
export function AcceptMark({
  w,
  named,
}: {
  /** accepted_for: an admin or dispatcher pressed it (acceptedForTech). */
  w: { status: string; accepted_at: string | null; accepted_for?: boolean };
  /** A technician's name is shown before it: the tick needs one to belong to. */
  named: boolean;
}) {
  if (named && w.accepted_at) {
    return (
      <span className="whitespace-nowrap">
        <Check
          className="ml-1 inline-block h-4 w-4 align-[-3px] text-green-600 dark:text-green-400"
          strokeWidth={3}
          role="img"
          aria-label="รับงานแล้ว"
        >
          <title>รับงานแล้ว</title>
        </Check>
        {w.accepted_for ? (
          <span
            className="ml-0.5"
            role="img"
            aria-label="แอดมินหรือผู้จ่ายงานกดรับแทนช่าง"
            title="แอดมินหรือผู้จ่ายงานกดรับแทนช่าง"
          >
            🎧
          </span>
        ) : null}
      </span>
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
