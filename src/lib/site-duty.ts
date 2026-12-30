import { bangkokDay, fmtDate } from "@/lib/format";
import { siteParts } from "@/lib/site-name";
import type { SessionContext } from "@/lib/data";

/**
 * Site-Duty (migration 0079): a Project Manager takes technicians for a project
 * site, and nobody can give them a job on the days they are there. Each comes
 * and goes: a stay (0084) is one stretch of theirs inside the project's days.
 *
 * The rule itself is in the database, which refuses the job whoever asks. What
 * is here says it in the app's words, before anything has been saved.
 */

type Db = SessionContext["supabase"];

/** A to-one embed comes back as an object; the generated types say array. */
const one = <T,>(v: unknown): T | null => ((Array.isArray(v) ? v[0] : v) as T | undefined) ?? null;

/** "Site-Duty P-001 · GSD 10042221 · โรงงาน A" */
export function siteDutyLabel(d: { project_code: unknown; sites?: unknown }): string {
  return [`Site-Duty ${d.project_code}`, ...siteParts(one<{ name: string }>(d.sites)?.name)].filter(Boolean).join(" · ");
}

/** "24-12-2026 – 30-12-2026", or the one day. */
export const dutyRange = (start: string, end: string) =>
  start === end ? fmtDate(start) : `${fmtDate(start)} – ${fmtDate(end)}`;

/** One stretch of one technician on the site: เข้า and ออก, both days included. */
export type Stay = { technician_id: string; start_date: string; end_date: string };

/** "15-12-2026 – 17-12-2026, 20-12-2026" — one technician's stays, in order. */
export const staysLabel = (stays: Pick<Stay, "start_date" | "end_date">[]) =>
  [...stays]
    .sort((a, b) => a.start_date.localeCompare(b.start_date))
    .map((s) => dutyRange(s.start_date, s.end_date))
    .join(", ");

/**
 * The link out of whatever was pasted: Google Maps on a phone shares the
 * place's name and the link together, and one typed may lack its https://.
 * Null when there is no link in it.
 */
export function mapLink(raw: string): string | null {
  const s = raw.trim();
  const found = /https?:\/\/\S+/i.exec(s)?.[0] ?? (/^[^\s/]+\.[^\s/]+(\/\S*)?$/.test(s) ? `https://${s}` : null);
  return found && URL.canParse(found) ? found : null;
}

/** The longest one may run, both ends counted; the database holds the same. */
export const MAX_DUTY_DAYS = 366;

/**
 * Why these technicians cannot take a job at this time, or null when they can.
 * A failed read says nothing and lets the save go on to the database, which
 * checks again.
 */
export async function siteDutyLock(
  supabase: Db,
  orgId: string,
  technicianIds: (string | null)[],
  startIso: string | null,
  endIso: string | null
): Promise<string | null> {
  const ids = [...new Set(technicianIds.filter((t): t is string => !!t))];
  if (!ids.length || !startIso) return null;
  const from = bangkokDay(startIso);
  const to = endIso && endIso > startIso ? bangkokDay(endIso) : from;
  const { data, error } = await supabase
    .from("site_duty_technicians")
    .select("start_date, end_date, technicians(name, nickname), site_duties(project_code)")
    .eq("org_id", orgId)
    .in("technician_id", ids)
    .lte("start_date", to)
    .gte("end_date", from);
  if (error) {
    console.error("[site-duty] could not read the lock", error.message);
    return null;
  }
  if (!data?.length) return null;
  const lines = data.map((r) => {
    const t = one<{ name: string; nickname: string | null }>(r.technicians);
    const d = one<{ project_code: string }>(r.site_duties);
    return `${t?.nickname || t?.name || "ช่าง"} (โครงการ ${d?.project_code}, ${dutyRange(r.start_date as string, r.end_date as string)})`;
  });
  return `ช่างถูกล็อกคิว Site-Duty: ${[...new Set(lines)].join(", ")} — เลือกช่างคนอื่นหรือเปลี่ยนวันนัด`;
}
