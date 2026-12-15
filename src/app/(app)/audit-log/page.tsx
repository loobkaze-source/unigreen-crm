import { redirect } from "next/navigation";
import { getSessionContext } from "@/lib/data";
import { loadAudit, TABLE_LABELS } from "@/lib/audit";
import { PageHeader } from "@/components/app/page-header";
import { ChangeLog } from "@/components/app/change-log";
import { Chip, ChipRow } from "@/components/ui/chip";

/**
 * Everything that changed, newest first, across the whole org.
 *
 * Each record's own page shows its own history; this is the other way of
 * asking — what happened today, what did that person change, which customer
 * got renamed. Narrowed by table with the chips; the last 200 of whatever is
 * chosen.
 */
export default async function AuditLogPage({
  searchParams,
}: {
  searchParams: Promise<{ table?: string }>;
}) {
  const { supabase, org, isAdmin } = await getSessionContext();
  // Sits under ตั้งค่า with the other admin pages, and is guarded like them.
  if (!isAdmin) redirect("/dashboard");
  const { table } = await searchParams;
  const chosen = table && TABLE_LABELS[table] ? table : undefined;
  const entries = await loadAudit(supabase, org.id, { table: chosen, limit: 200 });

  return (
    <div>
      <PageHeader
        title="ประวัติการเปลี่ยนแปลง"
        subtitle="ใครแก้อะไร เมื่อไหร่ จากอะไรเป็นอะไร — ทุกตารางหลักของระบบ"
      />
      <ChipRow className="mb-4" aria-label="ตาราง">
        {[["", "ทั้งหมด"], ...Object.entries(TABLE_LABELS)].map(([key, label]) => (
          <Chip
            key={key}
            href={key ? `/audit-log?table=${key}` : "/audit-log"}
            active={(chosen ?? "") === key}
          >
            {label}
          </Chip>
        ))}
      </ChipRow>
      <ChangeLog
        entries={entries}
        showRecord
        title={chosen ? `ประวัติ · ${TABLE_LABELS[chosen]}` : "200 รายการล่าสุด"}
        empty="ยังไม่มีการเปลี่ยนแปลงที่บันทึกไว้ — เริ่มบันทึกตั้งแต่วันนี้เป็นต้นไป"
      />
    </div>
  );
}
