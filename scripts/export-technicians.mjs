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
import { TECHNICIANS } from "./import-schema.mjs";
import { buildTemplateWorkbook } from "./import-workbook.mjs";
import { connect, loadTeams, loadTechnicians } from "./crm-connect.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const out = resolve(process.argv[2] ?? `${root}import-data/${TECHNICIANS.file}`);

const { sb, org } = await connect();
const [teams, techs] = await Promise.all([loadTeams(sb, org.id), loadTechnicians(sb, org.id)]);

const teamById = new Map(teams.map((t) => [t.id, t]));
const rank = (t) => teamById.get(t.team_id)?.position ?? Number.MAX_SAFE_INTEGER;
// The page's own order: team by team, the teamless last, each team by name.
techs.sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name, "th"));

const rows = techs.map((t) => ({
  name: t.name,
  nickname: t.nickname ?? "",
  team: teamById.get(t.team_id)?.name ?? "",
  phone: t.phone ?? "",
  email: t.email ?? "",
  skills: (t.skills ?? []).join(", "),
  certifications: (t.certifications ?? []).join(", "),
  active: t.active ? "ใช้งาน" : "ไม่ใช้งาน",
  id: t.id,
}));

const now = new Date().toLocaleString("th-TH", { dateStyle: "medium", timeStyle: "short" });
const notes = [
  `ส่งออกจากระบบเมื่อ ${now} · workspace ${org.name} · ช่าง ${rows.length} คน`,
  `ทีมที่มีอยู่ตอนนี้: ${teams.length ? teams.map((t) => t.name).join(" · ") : "(ยังไม่มีทีม)"}`,
  "ถ้ามีคนแก้ข้อมูลช่างในแอปหลังจากเวลานี้ แล้วนำไฟล์นี้เข้า ค่าในไฟล์จะทับของในแอป — โหมดทดลองจะบอกให้เห็นก่อนว่าอะไรจะเปลี่ยน",
];

mkdirSync(dirname(out), { recursive: true });
if (existsSync(out)) console.log(`(ไฟล์เดิมที่ ${out} ถูกเขียนทับ)`);
writeFileSync(out, buildTemplateWorkbook(TECHNICIANS, rows, notes));

const inTeam = rows.filter((r) => r.team).length;
console.log(`✓ ${out}`);
console.log(`  ช่าง ${rows.length} คน · อยู่ในทีม ${inTeam} · ไม่มีทีม ${rows.length - inTeam} · ทีม ${teams.length} ทีม`);
console.log("\nแก้ไฟล์แล้วนำเข้าด้วย:");
console.log(`  node scripts/import-technicians-sheet.mjs "${out}"            # ทดลอง ยังไม่เขียน`);
console.log(`  node scripts/import-technicians-sheet.mjs "${out}" --apply    # เขียนจริง`);
