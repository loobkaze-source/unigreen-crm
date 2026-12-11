/**
 * Writes the current กองช่าง — every technician and the team they are in — to
 * an Excel file you can edit and bring back with import-technicians-sheet.mjs.
 *
 *   node scripts/export-technicians.mjs                        # → import-data/technicians-edit.xlsx
 *   node scripts/export-technicians.mjs "some/where/else.xlsx"
 *
 * Read-only: nothing in the database is touched. The file goes to
 * /import-data, which is gitignored, because it holds staff names, phone
 * numbers and emails.
 */
import { writeFileSync, mkdirSync, existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { technicianSpec, SKILL_PREFIX, CERT_PREFIX, TICK } from "./import-schema.mjs";
import { buildTemplateWorkbook } from "./import-workbook.mjs";
import { connect, loadTeams, loadTechnicians, appPresets, fixSpelling } from "./crm-connect.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const out = resolve(process.argv[2] ?? `${root}import-data/technicians-edit.xlsx`);

const { sb, org } = await connect();
const [teams, techs] = await Promise.all([loadTeams(sb, org.id), loadTechnicians(sb, org.id)]);

const teamById = new Map(teams.map((t) => [t.id, t]));
const rank = (t) => teamById.get(t.team_id)?.position ?? Number.MAX_SAFE_INTEGER;
// The page's own order: team by team, the teamless last, each team by name.
techs.sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name, "th"));

/**
 * One ✓ column per skill and per certificate: the app's own list first, in its
 * order, then anything a technician holds that the list does not have (so no
 * one's existing skill is left without a column to live in).
 */
function columnsFor(preset, held) {
  const seen = new Set(preset.map((v) => v.toLowerCase()));
  const extra = [...new Set(held.map(fixSpelling))]
    .filter((v) => !seen.has(v.toLowerCase()))
    .sort((a, b) => a.localeCompare(b, "th"));
  return [...preset, ...extra];
}
const presets = appPresets();
const skillCols = columnsFor(presets.skills, techs.flatMap((t) => t.skills ?? []));
const certCols = columnsFor(presets.certs, techs.flatMap((t) => t.certifications ?? []));
const spec = technicianSpec({ skills: skillCols, certs: certCols });

const rows = techs.map((t) => {
  const row = {
    name: t.name,
    nickname: t.nickname ?? "",
    team: teamById.get(t.team_id)?.name ?? "",
    phone: t.phone ?? "",
    email: t.email ?? "",
    active: t.active ? "ใช้งาน" : "ไม่ใช้งาน",
    id: t.id,
  };
  const mySkills = new Set((t.skills ?? []).map((v) => fixSpelling(v).toLowerCase()));
  const myCerts = new Set((t.certifications ?? []).map((v) => fixSpelling(v).toLowerCase()));
  for (const n of skillCols) row[SKILL_PREFIX + n] = mySkills.has(n.toLowerCase()) ? TICK : "";
  for (const n of certCols) row[CERT_PREFIX + n] = myCerts.has(n.toLowerCase()) ? TICK : "";
  return row;
});

const now = new Date().toLocaleString("th-TH", { dateStyle: "medium", timeStyle: "short" });
const notes = [
  `ส่งออกจากระบบเมื่อ ${now} · workspace ${org.name} · ช่าง ${rows.length} คน`,
  `ทีมที่มีอยู่ตอนนี้: ${teams.length ? teams.map((t) => t.name).join(" · ") : "(ยังไม่มีทีม)"}`,
  "ถ้ามีคนแก้ข้อมูลช่างในแอปหลังจากเวลานี้ แล้วนำไฟล์นี้เข้า ค่าในไฟล์จะทับของในแอป — โหมดทดลองจะบอกให้เห็นก่อนว่าอะไรจะเปลี่ยน",
];

mkdirSync(dirname(out), { recursive: true });
if (existsSync(out)) console.log(`(ไฟล์เดิมที่ ${out} ถูกเขียนทับ)`);
try {
  writeFileSync(out, buildTemplateWorkbook(spec, rows, notes));
} catch (e) {
  if (e.code === "EBUSY" || e.code === "EPERM") {
    console.error(`✗ เขียน ${out} ไม่ได้ — ไฟล์เปิดค้างอยู่ใน Excel ปิดไฟล์ก่อนแล้วรันใหม่ (หรือระบุชื่อไฟล์อื่นเป็นอาร์กิวเมนต์)`);
    process.exit(1);
  }
  throw e;
}

const inTeam = rows.filter((r) => r.team).length;
console.log(`✓ ${out}`);
console.log(`  คอลัมน์ ✓: ทักษะ ${skillCols.length} · ใบเซอร์ ${certCols.length}`);
console.log(`  ช่าง ${rows.length} คน · อยู่ในทีม ${inTeam} · ไม่มีทีม ${rows.length - inTeam} · ทีม ${teams.length} ทีม`);
console.log("\nแก้ไฟล์แล้วนำเข้าด้วย:");
console.log(`  node scripts/import-technicians-sheet.mjs "${out}"            # ทดลอง ยังไม่เขียน`);
console.log(`  node scripts/import-technicians-sheet.mjs "${out}" --apply    # เขียนจริง`);
