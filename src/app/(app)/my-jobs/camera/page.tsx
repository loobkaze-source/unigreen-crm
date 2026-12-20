import { Camera } from "lucide-react";
import { fetchAll, getSessionContext } from "@/lib/data";
import { PageHeader } from "@/components/app/page-header";
import { EmptyState } from "@/components/ui/empty-state";
import { woCode } from "../../work-orders/constants";
import { CameraView } from "./camera-view";

type JobRow = {
  id: string;
  number: number | null;
  report_no: string | null;
  title: string;
  scheduled_start: string | null;
  sites: { name: string } | null;
  companies: { name: string } | null;
};

/**
 * กล้องถ่ายรูป — the technician picks one of their own jobs and photographs it.
 * The photo stays on the phone; its QR leads to the record of the shot.
 */
export default async function CameraPage() {
  const { supabase, org, userId } = await getSessionContext();
  const { data: tech, error } = await supabase
    .from("technicians")
    .select("id")
    .eq("org_id", org.id)
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw new Error(error.message);

  // Closed jobs still waiting for review are in: that is when somebody asks
  // for the one photo that was missed.
  const rows = tech
    ? await fetchAll<JobRow>(
        () =>
          supabase
            .from("work_orders")
            .select("id, number, report_no, title, scheduled_start, sites(name), companies(name)")
            .eq("org_id", org.id)
            .eq("technician_id", tech.id)
            .not("status", "in", "(completed,cancelled)")
            .order("scheduled_start", { ascending: true, nullsFirst: false })
            .order("id") as never
      )
    : [];

  return (
    <div>
      <PageHeader
        title="กล้องถ่ายรูป"
        subtitle="เลือกงานแล้วถ่ายได้เลย รูปมีวันเวลา พิกัด และ QR และเก็บไว้ในมือถือเครื่องนี้"
      />
      {rows.length ? (
        <CameraView
          jobs={rows.map((r) => ({
            id: r.id,
            code: woCode(r),
            title: r.title,
            place: r.sites?.name ?? r.companies?.name ?? null,
            scheduledStart: r.scheduled_start,
          }))}
        />
      ) : (
        <EmptyState
          icon={Camera}
          title={tech ? "ไม่มีงานที่เปิดอยู่" : "บัญชีนี้ยังไม่ได้ผูกกับรายชื่อช่าง"}
          description={
            tech
              ? "QR บนรูปต้องอ้างอิงใบงาน เมื่อได้รับมอบหมายงานแล้วงานจะขึ้นที่นี่"
              : "ให้ผู้ดูแลระบบผูกผู้ใช้นี้กับช่างในหน้า กองช่าง ก่อน"
          }
        />
      )}
    </div>
  );
}
