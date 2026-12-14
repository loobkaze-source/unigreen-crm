import { CalendarDays } from "lucide-react";
import { getSessionContext } from "@/lib/data";
import { PageHeader } from "@/components/app/page-header";
import { EmptyState } from "@/components/ui/empty-state";
import { TechnicianCalendar } from "../../technicians/calendar/technician-calendar";
import { loadCalendarData } from "../../technicians/calendar/load";

/**
 * ปฏิทินของฉัน — the technician's own month: their jobs (as lead or crew),
 * their courses, their leave and the company holidays. The same calendar as
 * the office's ปฏิทินช่าง, narrowed to one person and read only for them.
 */
export default async function MyCalendarPage() {
  const { supabase, org, userId } = await getSessionContext();

  const { data: tech, error } = await supabase
    .from("technicians")
    .select("id")
    .eq("org_id", org.id)
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw new Error(error.message);

  if (!tech) {
    return (
      <div>
        <PageHeader title="ปฏิทินของฉัน" />
        <EmptyState
          icon={CalendarDays}
          title="บัญชีนี้ยังไม่ได้ผูกกับรายชื่อช่าง"
          description="ให้ผู้ดูแลระบบผูกผู้ใช้นี้กับช่างในหน้า กองช่าง ก่อน"
        />
      </div>
    );
  }

  const data = await loadCalendarData(supabase, org.id, tech.id as string);
  return <TechnicianCalendar {...data} selfId={tech.id as string} />;
}
