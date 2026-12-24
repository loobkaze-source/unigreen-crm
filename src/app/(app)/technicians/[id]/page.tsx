import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, FileBarChart, ThumbsDown, ThumbsUp } from "lucide-react";
import { requireFullAccess } from "@/lib/page-access";
import { row, rows } from "@/lib/data";
import { fmtDateTime } from "@/lib/format";
import type { Technician, WorkOrderResponse } from "@/lib/database.types";
import { PageHeader } from "@/components/app/page-header";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";

/** How far back the record goes on screen; a year of answers fits well inside. */
const LIMIT = 500;

/**
 * A technician's record: every job they were given and how they answered it,
 * รับงาน or ปฏิเสธ with the reason, newest first, and the totals on top. A job
 * an admin or dispatcher accepted for them names who pressed.
 */
export default async function TechnicianHistoryPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const { supabase, org, isAdmin } = await requireFullAccess();

  const [techRes, responsesRes] = await Promise.all([
    supabase.from("technicians").select("*").eq("org_id", org.id).eq("id", id).maybeSingle(),
    supabase
      .from("work_order_responses")
      .select("*")
      .eq("org_id", org.id)
      .eq("technician_id", id)
      .order("created_at", { ascending: false })
      .limit(LIMIT),
  ]);
  const tech = row<Technician>(techRes);
  if (!tech) notFound();
  const responses = rows<WorkOrderResponse>(responsesRes);

  // Pressed by someone other than the technician's own login.
  const pressedFor = (r: WorkOrderResponse) =>
    r.response === "accepted" && !!r.created_by && r.created_by !== tech.user_id;
  const presserIds = [...new Set(responses.filter(pressedFor).map((r) => r.created_by as string))];
  const pressers = new Map(
    presserIds.length
      ? rows<{ id: string; full_name: string | null }>(
          await supabase.from("profiles").select("id, full_name").in("id", presserIds)
        ).map((p) => [p.id, p.full_name])
      : []
  );

  const accepted = responses.filter((r) => r.response === "accepted").length;
  const declined = responses.length - accepted;
  const declineRate = responses.length ? Math.round((declined / responses.length) * 100) : null;

  return (
    <div className="max-w-4xl">
      {/* A bordered button, not a line of muted text: on a phone or a tablet
          this is the only way back to the list. */}
      <Link
        href="/technicians"
        className="mb-4 inline-flex min-h-(--control-h) items-center gap-2 rounded-lg border border-border bg-card px-4 py-2.5 text-sm font-semibold shadow-sm transition-colors hover:border-primary hover:text-primary active:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <ArrowLeft className="h-4.5 w-4.5" /> กลับไปรายชื่อช่าง
      </Link>
      <PageHeader
        title={tech.nickname ? `${tech.name} (${tech.nickname})` : tech.name}
        subtitle="ประวัติการรับงานและปฏิเสธงาน"
      >
        {isAdmin ? (
          <Link
            href={`/technicians/${tech.id}/report`}
            className="inline-flex h-(--control-h) items-center gap-2 whitespace-nowrap rounded-md border border-border bg-card px-3 text-sm font-medium shadow-sm transition-colors hover:bg-muted active:bg-border/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background"
          >
            <FileBarChart className="h-4 w-4 text-primary" /> รายงานการทำงาน
          </Link>
        ) : null}
      </PageHeader>

      <div className="mb-4 grid grid-cols-3 gap-2 sm:mb-6 sm:gap-3">
        <Stat label="รับงาน" value={accepted} tone="text-success" />
        <Stat label="ปฏิเสธ" value={declined} tone="text-destructive" />
        <Stat
          label="อัตราปฏิเสธ"
          value={declineRate === null ? "—" : `${declineRate}%`}
          tone="text-foreground"
        />
      </div>

      {responses.length === 0 ? (
        <EmptyState
          icon={ThumbsUp}
          title="ยังไม่มีประวัติ"
          description="เมื่อช่างกดรับงานหรือปฏิเสธงาน จะบันทึกไว้ที่นี่"
        />
      ) : (
        <div className="overflow-x-auto rounded-lg border border-border bg-card shadow-sm">
          {/* Four columns need more than a phone has: there the date and the
              reason move under the job, and the table is two columns wide. */}
          <table className="w-full text-sm">
            <thead className="border-b border-border bg-muted/40 text-left text-xs text-muted-foreground">
              <tr>
                <th className="hidden whitespace-nowrap px-4 py-2 font-medium sm:table-cell">วันเวลา</th>
                <th className="px-3 py-2 font-medium sm:px-4">งาน</th>
                <th className="whitespace-nowrap px-3 py-2 font-medium sm:px-4">การตอบรับ</th>
                <th className="hidden px-4 py-2 font-medium sm:table-cell">เหตุผล</th>
              </tr>
            </thead>
            <tbody>
              {responses.map((r) => (
                <tr key={r.id} className="border-b border-border align-top last:border-0">
                  <td className="hidden whitespace-nowrap px-4 py-2.5 text-muted-foreground sm:table-cell">
                    {fmtDateTime(r.created_at)}
                  </td>
                  <td className="px-3 py-2.5 sm:px-4">
                    {r.work_order_id ? (
                      <Link
                        href={`/work-orders/${r.work_order_id}`}
                        // The padding is the link's target under a thumb; the
                        // negative margin keeps the row the height it was.
                        className="rounded-sm break-words font-medium hover:text-primary hover:underline active:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:-my-2 pointer-coarse:inline-block pointer-coarse:py-2 sm:font-normal"
                      >
                        {r.job_label || "ใบสั่งงาน"}
                      </Link>
                    ) : (
                      <span className="break-words text-muted-foreground">
                        {r.job_label || "ใบสั่งงาน"} (ลบแล้ว)
                      </span>
                    )}
                    <div className="mt-0.5 whitespace-nowrap text-xs text-muted-foreground sm:hidden">
                      {fmtDateTime(r.created_at)}
                    </div>
                    {r.reason ? (
                      <div className="mt-0.5 break-words text-xs sm:hidden">เหตุผล: {r.reason}</div>
                    ) : null}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2.5 sm:px-4">
                    {r.response === "accepted" ? (
                      <Badge tone="success">
                        <ThumbsUp className="h-3 w-3" />
                        รับงาน
                      </Badge>
                    ) : (
                      <Badge tone="danger">
                        <ThumbsDown className="h-3 w-3" />
                        ปฏิเสธ
                      </Badge>
                    )}
                    {pressedFor(r) ? (
                      <div className="mt-1 whitespace-normal break-words text-xs text-muted-foreground">
                        กดรับแทนโดย {pressers.get(r.created_by as string) || "ไม่ทราบชื่อ"}
                      </div>
                    ) : null}
                  </td>
                  <td className="hidden break-words px-4 py-2.5 sm:table-cell">
                    {r.reason || <span className="text-muted-foreground">—</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {responses.length === LIMIT ? (
            <p className="border-t border-border px-3 py-2 text-xs text-muted-foreground sm:px-4">
              แสดง {LIMIT} รายการล่าสุด
            </p>
          ) : null}
        </div>
      )}
    </div>
  );
}

function Stat({ label, value, tone }: { label: string; value: number | string; tone: string }) {
  return (
    <div className="min-w-0 rounded-lg border border-border bg-card p-3 shadow-sm sm:p-4">
      <div className="truncate text-xs text-muted-foreground">{label}</div>
      <div className={`mt-1 text-xl font-bold tabular-nums sm:text-2xl ${tone}`}>{value}</div>
    </div>
  );
}
