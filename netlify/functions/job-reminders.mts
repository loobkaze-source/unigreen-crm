import { createHash } from "node:crypto";

/**
 * The clock behind job reminders: once a minute, asks the app to remind
 * technicians whose job starts in 15, 10 or 5 minutes. The work itself is in
 * the app (src/app/api/cron/job-reminders); this only knocks on its door with
 * the shared secret (same rule as src/lib/cron-secret.ts).
 *
 * Netlify runs scheduled functions on the published production deploy only.
 */

function secret(): string {
  if (process.env.CRON_SECRET) return process.env.CRON_SECRET;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
  return key ? createHash("sha256").update(`unicloud-cron:${key}`).digest("hex") : "";
}

export default async function jobReminders() {
  const base = process.env.URL;
  const s = secret();
  if (!base || !s) {
    console.warn("job-reminders: URL or secret missing; skipped");
    return;
  }
  const res = await fetch(`${base}/api/cron/job-reminders`, {
    method: "POST",
    headers: { authorization: `Bearer ${s}` },
  });
  console.log("job-reminders:", res.status, await res.text());
}

export const config = { schedule: "* * * * *" };
