import { redirect } from "next/navigation";
import { getSessionContext } from "@/lib/data";
import { TECH_HOME } from "@/lib/nav-access";
import { canSeeTeamQueue } from "@/lib/roles";
import { TechnicianCalendar } from "../../technicians/calendar/technician-calendar";
import { loadCalendarData } from "../../technicians/calendar/load";

/**
 * คิวงานช่าง — the office's ปฏิทินช่าง for a Project Engineer: everyone's
 * queue, to look at. Nothing in it opens or can be changed, since the jobs and
 * activities behind it are not theirs.
 */
export default async function TeamCalendarPage() {
  const { supabase, org, isAdmin, appRoles } = await getSessionContext();
  if (!canSeeTeamQueue(isAdmin, appRoles)) redirect(TECH_HOME);

  const data = await loadCalendarData(supabase, org.id);
  return (
    <TechnicianCalendar
      {...data}
      entries={data.entries.map((e) => ({ ...e, href: null }))}
      readOnly
    />
  );
}
