import { requireFullAccess } from "@/lib/page-access";
import { canSetStandby } from "@/lib/roles";
import { TechnicianCalendar } from "./technician-calendar";
import { loadCalendarData } from "./load";

/** ปฏิทินช่าง — who is booked where, by person or by team. */
export default async function TechnicianCalendarPage() {
  const { supabase, org, isAdmin, appRoles } = await requireFullAccess();
  const data = await loadCalendarData(supabase, org.id);
  return <TechnicianCalendar {...data} canEditDaysOff={isAdmin} canEditStandby={canSetStandby(isAdmin, appRoles)} />;
}
