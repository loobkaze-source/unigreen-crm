import { createHash, timingSafeEqual } from "node:crypto";

/**
 * The shared secret the scheduled function (netlify/functions) shows when it
 * calls a cron route. CRON_SECRET if set; otherwise one derived from the
 * service-role key, which both sides already have, so the clock works without
 * a new variable to set. Empty when neither exists: then every call is refused.
 */
export function cronSecret(): string {
  if (process.env.CRON_SECRET) return process.env.CRON_SECRET;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
  return key ? createHash("sha256").update(`unicloud-cron:${key}`).digest("hex") : "";
}

export function isCronRequest(request: Request): boolean {
  const want = cronSecret();
  const got = (request.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!want || !got) return false;
  const a = Buffer.from(want);
  const b = Buffer.from(got);
  return a.length === b.length && timingSafeEqual(a, b);
}
