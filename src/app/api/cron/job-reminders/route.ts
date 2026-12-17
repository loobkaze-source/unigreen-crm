import { isCronRequest } from "@/lib/cron-secret";
import { sendJobReminders } from "@/lib/push";

/**
 * Called once a minute by netlify/functions/job-reminders.mts: reminds
 * technicians 15, 10 and 5 minutes before a job's เวลาไป (src/lib/push.ts).
 * Refuses anyone without the cron secret.
 */
export async function POST(request: Request) {
  if (!isCronRequest(request)) return new Response("forbidden", { status: 403 });
  const result = await sendJobReminders();
  return Response.json(result);
}
