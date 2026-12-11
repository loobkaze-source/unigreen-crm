/**
 * Connects a script to Supabase with the service-role key, and finds the one
 * organisation it is allowed to write to.
 *
 * .env.local is looked for in the repo root, next to this scripts/ folder. The
 * older import scripts point at "c:/CRM/.env.local", a path that no longer
 * exists on this machine; resolving from the script's own location means the
 * project can sit wherever it is cloned.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createClient } from "@supabase/supabase-js";

const ENV_PATH = fileURLToPath(new URL("../.env.local", import.meta.url));

export async function connect() {
  let text;
  try {
    text = readFileSync(ENV_PATH, "utf8");
  } catch {
    throw new Error(`ไม่พบไฟล์ ${ENV_PATH} — ต้องมี NEXT_PUBLIC_SUPABASE_URL และ SUPABASE_SERVICE_ROLE_KEY`);
  }
  const env = Object.fromEntries(
    text
      .split(/\r?\n/)
      .filter((l) => l && !l.startsWith("#") && l.includes("="))
      .map((l) => {
        const i = l.indexOf("=");
        return [l.slice(0, i).trim(), l.slice(i + 1).trim()];
      })
  );

  const url = env.NEXT_PUBLIC_SUPABASE_URL;
  const key = env.SUPABASE_SERVICE_ROLE_KEY || "";
  if (!url || key.length < 40 || /your-|placeholder/i.test(key)) {
    throw new Error("ต้องมี NEXT_PUBLIC_SUPABASE_URL และ SUPABASE_SERVICE_ROLE_KEY ที่ใช้ได้ใน .env.local");
  }
  const sb = createClient(url, key, { auth: { persistSession: false } });

  const { data: orgs, error } = await sb.from("organizations").select("id, name");
  if (error || !orgs?.length) throw new Error(`อ่าน organizations ไม่ได้: ${error?.message ?? "ไม่มีข้อมูล"}`);
  // Service-role writes bypass row-level security, so "which org" is this
  // script's decision. With two it would be a guess.
  if (orgs.length > 1) throw new Error(`มี organization ${orgs.length} รายการ — สคริปต์นี้รองรับแค่ 1 workspace`);

  return { sb, org: orgs[0], url };
}

/** The teams of an org, in the order the page lists them. */
export async function loadTeams(sb, orgId) {
  const { data, error } = await sb
    .from("technician_teams")
    .select("id, name, position")
    .eq("org_id", orgId)
    .order("position", { ascending: true })
    .order("name", { ascending: true });
  if (error) throw new Error(`อ่านทีมไม่ได้: ${error.message}`);
  return data ?? [];
}

export async function loadTechnicians(sb, orgId) {
  const { data, error } = await sb
    .from("technicians")
    .select("id, name, nickname, phone, email, skills, certifications, active, team_id")
    .eq("org_id", orgId)
    .order("name", { ascending: true });
  if (error) throw new Error(`อ่านช่างไม่ได้: ${error.message}`);
  return data ?? [];
}

/**
 * The sheet wrote "Dispensor" once; the app and the work-order types say
 * "Dispenser". The export and the sheet importer apply the same correction so a
 * technician never ends up with the two spellings side by side.
 */
export const SPELLING = new Map([["Dispensor", "Dispenser"]]);
export const fixSpelling = (v) => SPELLING.get(v) ?? v;

/**
 * The skills and certificates the technicians page offers as chips, read from
 * its source so this list cannot drift from the page. Empty if the page moves
 * or the lists are renamed — callers then fall back to what is already in use.
 */
export function appPresets() {
  try {
    const src = readFileSync(
      fileURLToPath(new URL("../src/app/(app)/technicians/technicians-view.tsx", import.meta.url)),
      "utf8"
    );
    const grab = (name) => {
      const m = src.match(new RegExp(`const ${name} = \\[([\\s\\S]*?)\\];`));
      return m ? [...m[1].matchAll(/"([^"]+)"/g)].map((x) => x[1]) : [];
    };
    return { skills: grab("SKILLS"), certs: grab("CERTS") };
  } catch {
    return { skills: [], certs: [] };
  }
}
