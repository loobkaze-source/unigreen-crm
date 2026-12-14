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
 * รับงาน or ปฏิเสธ with the reason, newest first, and the totals on top.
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

  const accepted = responses.filter((r) => r.response === "accepted").length;
  const declined = responses.length - accepted;
  const declineRate = responses.length ? Math.round((declined / responses.length) * 100) : null;

  return (
    <div className="max-w-4xl">
      <Link
        href="/technicians"
        className="mb-4 inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="h-4 w-4" /> กลับไปรายชื่อช่าง
      </Link>
      <PageHeader
        title={tech.nickname ? `${tech.name} (${tech.nickname})` : tech.name}
        subtitle="ประวัติการรับงานและปฏิเสธงาน"
      >
        {isAdmin ? (
          <Link
            href={`/technicians/${tech.id}/report`}
            className="inline-flex h-9 items-center gap-2 rounded-md border border-border bg-card px-3 text-sm font-medium shadow-sm hover:bg-muted"
          >
            <FileBarChart className="h-4 w-4 text-primary" /> รายงานการทำงาน
          </Link>
        ) : null}
      </PageHeader>

      <div className="mb-6 grid grid-cols-3 gap-3">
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
        <div className="overflow-x-auto rounded-lg border border-border bg-card">
          <table className="w-full text-sm">
            <thead className="border-b border-border text-left text-xs text-muted-foreground">
              <tr>
                <th className="px-4 py-2 font-medium">วันเวลา</th>
                <th className="px-4 py-2 font-medium">งาน</th>
                <th className="px-4 py-2 font-medium">การตอบรับ</th>
                <th className="px-4 py-2 font-medium">เหตุผล</th>
              </tr>
            </thead>
            <tbody>
              {responses.map((r) => (
                <tr key={r.id} className="border-b border-border last:border-0 align-top">
                  <td className="whitespace-nowrap px-4 py-2.5 text-muted-foreground">
                    {fmtDateTime(r.created_at)}
                  </td>
                  <td className="px-4 py-2.5">
                    {r.work_order_id ? (
                      <Link href={`/work-orders/${r.work_order_id}`} className="hover:text-primary hover:underline">
                        {r.job_label || "ใบสั่งงาน"}
                      </Link>
                    ) : (
                      <span className="text-muted-foreground">{r.job_label || "ใบสั่งงาน"} (ลบแล้ว)</span>
                    )}
                  </td>
                  <td className="whitespace-nowrap px-4 py-2.5">
                    {r.response === "accepted" ? (
                      <Badge tone="success">
                        <ThumbsUp className="mr-1 inline h-3 w-3" />
                        รับงาน
                      </Badge>
                    ) : (
                      <Badge tone="danger">
                        <ThumbsDown className="mr-1 inline h-3 w-3" />
                        ปฏิเสธ
                      </Badge>
                    )}
                  </td>
                  <td className="px-4 py-2.5">{r.reason || <span className="text-muted-foreground">—</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {responses.length === LIMIT ? (
            <p className="px-4 py-2 text-xs text-muted-foreground">แสดง {LIMIT} รายการล่าสุด</p>
          ) : null}
        </div>
      )}
    </div>
  );
}

function Stat({ label, value, tone }: { label: string; value: number | string; tone: string }) {
  return (
    <div className="rounded-lg border border-border bg-card p-4 shadow-sm">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className={`mt-1 text-2xl font-bold ${tone}`}>{value}</div>
    </div>
  );
}
