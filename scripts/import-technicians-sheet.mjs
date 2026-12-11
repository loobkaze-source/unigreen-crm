/**
 * Reads back the กองช่าง sheet written by export-technicians.mjs and applies
 * what was edited.
 *
 *   node scripts/import-technicians-sheet.mjs <file.xlsx>            # dry run — writes nothing
 *   node scripts/import-technicians-sheet.mjs <file.xlsx> --apply    # actually writes
 *
 * Different from import-xlsx.mjs on purpose:
 *
 *   - The sheet is the whole truth for each row it covers. A blank team means
 *     no team, a blank skills cell means no skills. (import-xlsx treats blank as
 *     "leave alone", which could never clear anything.) The one exception is
 *     `active`: blank there changes nothing, so an emptied cell cannot quietly
 *     switch a technician off.
 *   - It never creates a technician. Every technician belongs to a user account
 *     that has to exist first; a row that matches nobody is reported and left.
 *   - `user_id` — the account, and with it the username — is never written.
 *   - Skills and certificates are one ✓ column each ("ทักษะ: Solar"). A ticked
 *     cell is a skill held, an empty one is not. A skill with no column in the
 *     file is left alone.
 *   - Rows are matched on the `id` column first, then on name, so a technician
 *     can be renamed in the sheet without becoming "someone who is not found".
 *
 * Only the fields that actually differ are written, and only for rows whose
 * technician was found. Technicians missing from the file are not touched.
 *
 * Dry by default. Take a backup first:  node scripts/backup.mjs
 */
import { basename } from "node:path";
import { readSheet } from "./xlsx-read.mjs";
import { SKILL_PREFIX, CERT_PREFIX } from "./import-schema.mjs";
import { connect, loadTeams, loadTechnicians, appPresets, fixSpelling } from "./crm-connect.mjs";

const args = process.argv.slice(2);
const APPLY = args.includes("--apply");
const FILE = args.find((a) => !a.startsWith("--"));
if (!FILE) {
  console.error('ใช้: node scripts/import-technicians-sheet.mjs "<ไฟล์.xlsx>" [--apply]');
  process.exit(1);
}

// ---------------------------------------------------------------------------
//  Helpers
// ---------------------------------------------------------------------------

const clean = (v) => String(v ?? "").replace(/\s+/g, " ").trim();
/** Thai SARA AM typed as one character or as the two it is drawn from — see import-xlsx.mjs. */
const foldSaraAm = (v) => v.replace(/ํา/g, "ำ");
/** Loose key for matching human-typed text. */
const norm = (v) => foldSaraAm(clean(v)).toLowerCase();

const sameSet = (a, b) => a.length === b.length && [...a].sort().join("\u0000") === [...b].sort().join("\u0000");

/**
 * A ✓ cell. Anything typed counts (✓, x, 1, yes) except the things that read as
 * "no" — someone who types 0 or "ไม่" in a box means it is not ticked.
 */
const NOT_TICKED = new Set(["0", "false", "no", "n", "-", "ไม่", "✗", "×"]);
const isTick = (v) => clean(v) !== "" && !NOT_TICKED.has(norm(v));

// ---------------------------------------------------------------------------
//  Load
// ---------------------------------------------------------------------------

const { sb, org } = await connect();
const [techs, teams] = await Promise.all([loadTechnicians(sb, org.id), loadTeams(sb, org.id)]);

const sheet = readSheet(FILE);
const header = (sheet.rows[0] ?? []).map(clean);
const col = (k) => header.indexOf(k);
const has = (k) => col(k) >= 0;
if (!has("name") && !has("id")) {
  console.error(`✗ ${basename(FILE)} ไม่ใช่ไฟล์แก้ไขกองช่าง — ไม่พบคอลัมน์ name หรือ id (ต้องสร้างไฟล์ด้วย node scripts/export-technicians.mjs)`);
  process.exit(1);
}
const KNOWN_COLS = ["name", "nickname", "team", "phone", "email", "active", "id"];
/** "ทักษะ: Solar" / "ใบเซอร์: จป.ที่สูง" — one ✓ column per skill or certificate. */
const tickColumns = (prefix) =>
  header
    .map((h, i) => ({ i, m: h.match(new RegExp(`^${prefix.trim().replace(":", "")}\\s*:\\s*(.+)$`)) }))
    .filter((x) => x.m)
    .map((x) => ({ i: x.i, name: clean(x.m[1]) }));
const skillCols = tickColumns(SKILL_PREFIX);
const certCols = tickColumns(CERT_PREFIX);
const tickIdx = new Set([...skillCols, ...certCols].map((c) => c.i));
const unknownCols = header.filter((h, i) => h && !KNOWN_COLS.includes(h) && !tickIdx.has(i));

/** Skills and certificates already on someone, plus the app's presets. */
const preset = appPresets();
const knownSkills = new Map();
const knownCerts = new Map();
for (const v of [...preset.skills, ...techs.flatMap((t) => t.skills ?? [])]) knownSkills.set(norm(v), v);
for (const v of [...preset.certs, ...techs.flatMap((t) => t.certifications ?? [])]) knownCerts.set(norm(v), v);

const byId = new Map(techs.map((t) => [t.id, t]));
const byName = new Map();
for (const t of techs) {
  const k = norm(t.name);
  byName.set(k, [...(byName.get(k) ?? []), t]);
}

/** Teams by name; grows as new ones are planned so a second row naming it finds it. */
const teamByName = new Map(teams.map((t) => [norm(t.name), { ...t, isNew: false }]));
let nextPosition = teams.reduce((m, t) => Math.max(m, t.position ?? 0), 0);
const teamName = (id) => teams.find((t) => t.id === id)?.name ?? null;

// ---------------------------------------------------------------------------
//  Plan every row
// ---------------------------------------------------------------------------

const plan = [];
const problems = [];
const warnings = [];
const claimed = new Map(); // technician id -> "แถว N"
const inFile = new Set(); // technicians the file mentions, even if their row was skipped

for (let i = 1; i < sheet.rows.length; i++) {
  const cells = sheet.rows[i];
  const rowNo = i + 1;
  if (cells.every((c) => clean(c) === "")) continue;
  const get = (k) => (has(k) ? clean(cells[col(k)]) : undefined);
  const label = get("name") || get("id") || `แถว ${rowNo}`;
  const skip = (why) => problems.push(`แถว ${rowNo}  ${label} — ${why}`);

  // --- which technician ---------------------------------------------------
  let hit = null;
  let by = "";
  const id = get("id");
  if (id && byId.has(id)) {
    hit = byId.get(id);
    by = "id";
  } else {
    const name = get("name");
    if (!name) {
      skip(id ? `id “${id}” ไม่ตรงกับช่างคนไหนในระบบ และไม่มีชื่อให้ใช้จับคู่` : "ไม่มีชื่อ");
      continue;
    }
    const found = byName.get(norm(name)) ?? [];
    if (found.length > 1) {
      skip(`ในระบบมีช่างชื่อนี้ ${found.length} คน — ระบุ id ในแถวนี้เพื่อบอกว่าคนไหน`);
      continue;
    }
    if (!found.length) {
      skip(`ไม่พบช่างชื่อนี้ในระบบ — ไฟล์นี้ไม่สร้างช่างใหม่ (ต้องสร้างผู้ใช้ role Technician ที่หน้าผู้ใช้ก่อน)`);
      continue;
    }
    hit = found[0];
    by = id ? `ชื่อ (id “${id}” ไม่ตรงกับในระบบ)` : "ชื่อ";
  }
  if (claimed.has(hit.id)) {
    skip(`ชี้ไปที่ช่างคนเดียวกับ${claimed.get(hit.id)} ถ้าปล่อยไว้จะทับกัน`);
    continue;
  }
  claimed.set(hit.id, `แถว ${rowNo} “${label}”`);
  inFile.add(hit.id);

  // --- what the row says ---------------------------------------------------
  const errors = [];
  const want = {};
  const changes = [];
  const note = [];

  if (has("name")) {
    const v = get("name");
    if (!v) errors.push("ช่องชื่อว่าง — ชื่อห้ามว่าง");
    else want.name = v;
  }
  if (has("nickname")) want.nickname = get("nickname") || null;
  if (has("phone")) want.phone = get("phone") || null;
  if (has("email")) {
    const v = get("email") || null;
    if (v && !/^\S+@\S+\.\S+$/.test(v)) errors.push(`อีเมลไม่ถูกรูปแบบ (“${v}”)`);
    else want.email = v;
  }
  if (has("active")) {
    const v = get("active");
    if (v) {
      const n = norm(v);
      if (["ใช้งาน", "true", "1", "yes", "y", "active"].includes(n)) want.active = true;
      else if (["ไม่ใช้งาน", "false", "0", "no", "n", "inactive"].includes(n)) want.active = false;
      else errors.push(`active ต้องเป็น “ใช้งาน” หรือ “ไม่ใช้งาน” (ได้ “${v}”)`);
    }
  }
  // Each ✓ column decides one value. A value with no column in the file is
  // left as it is, so dropping a column from the sheet never strips it from anyone.
  for (const [key, cols, known, labelTh] of [
    ["skills", skillCols, knownSkills, "ทักษะ"],
    ["certifications", certCols, knownCerts, "ใบเซอร์"],
  ]) {
    if (!cols.length) continue;
    const named = cols.map((c) => fixSpelling(c.name));
    const decided = new Set(named.map(norm));
    const kept = (hit[key] ?? []).map(fixSpelling).filter((v) => !decided.has(norm(v)));
    const ticked = cols
      .filter((c) => isTick(cells[c.i]))
      .map((c) => known.get(norm(fixSpelling(c.name))) ?? fixSpelling(c.name)); // adopt the spelling already in use
    want[key] = [...new Set([...kept, ...ticked])];
    for (const v of ticked) {
      if (!known.has(norm(v))) note.push(`${labelTh}ใหม่ที่ไม่เคยมีในระบบ: “${v}” (ถ้าพิมพ์ผิดให้แก้ชื่อหัวคอลัมน์ก่อนนำเข้า)`);
    }
  }
  // Learn a new value so the second row that uses it is not warned about again.
  for (const v of want.skills ?? []) knownSkills.set(norm(v), v);
  for (const v of want.certifications ?? []) knownCerts.set(norm(v), v);

  let newTeam = null;
  if (has("team")) {
    const v = get("team");
    if (!v) want.team_id = null;
    else {
      let t = teamByName.get(norm(v));
      if (!t) {
        t = { id: null, name: v, position: ++nextPosition, isNew: true };
        teamByName.set(norm(v), t);
        newTeam = t;
      }
      want.team = t;
      want.team_id = t.id; // null until the team has been created
    }
  }

  if (errors.length) {
    skip(errors.join("; "));
    claimed.delete(hit.id);
    continue;
  }

  // --- the difference -------------------------------------------------------
  const diffText = (k, label, fmt = (x) => x ?? "—") => {
    if (!(k in want)) return;
    const before = k === "team_id" ? teamName(hit.team_id) : hit[k];
    const after = k === "team_id" ? (want.team ? want.team.name : null) : want[k];
    if (clean(before) === clean(after)) return;
    changes.push(`${label}: ${fmt(before)} → ${fmt(after)}`);
  };
  diffText("name", "ชื่อ");
  diffText("nickname", "ชื่อเล่น");
  diffText("team_id", "ทีม", (x) => x ?? "ไม่มีทีม");
  diffText("phone", "เบอร์");
  diffText("email", "อีเมล");
  if ("active" in want && hit.active !== want.active)
    changes.push(`สถานะ: ${hit.active ? "ใช้งาน" : "ไม่ใช้งาน"} → ${want.active ? "ใช้งาน" : "ไม่ใช้งาน"}`);
  for (const [k, labelTh] of [["skills", "ทักษะ"], ["certifications", "ใบเซอร์"]]) {
    if (!(k in want) || sameSet(hit[k] ?? [], want[k])) continue;
    const gone = (hit[k] ?? []).filter((v) => !want[k].includes(v));
    const added = want[k].filter((v) => !(hit[k] ?? []).includes(v));
    if (added.length) changes.push(`${labelTh}: เพิ่ม ${added.join(", ")}`);
    if (gone.length) changes.push(`${labelTh}: เอาออก ${gone.join(", ")}`);
  }

  plan.push({ rowNo, hit, by, want, changes, note, newTeam });
}

// ---------------------------------------------------------------------------
//  Report
// ---------------------------------------------------------------------------

console.log(`workspace : ${org.name}`);
console.log(`ไฟล์      : ${FILE}`);
console.log(APPLY ? "โหมด      : เขียนจริง" : "โหมด      : ทดลอง (dry run) — ยังไม่เขียนอะไร ใส่ --apply เพื่อเขียนจริง");
if (unknownCols.length) console.log(`⚠ คอลัมน์ที่ไม่รู้จัก (ไม่ได้ใช้): ${unknownCols.join(", ")}`);

const newTeams = [...new Map(plan.filter((p) => p.newTeam).map((p) => [p.newTeam.name, p.newTeam])).values()];
if (newTeams.length) {
  console.log(`\n★ จะสร้างทีมใหม่ ${newTeams.length} ทีม: ${newTeams.map((t) => `“${t.name}”`).join(", ")}`);
  console.log("  (ถ้าเป็นแค่พิมพ์ชื่อทีมผิด ให้แก้ในไฟล์ก่อน — ไม่งั้นจะได้ทีมเกินมา)");
}

console.log("");
let changed = 0;
for (const p of plan) {
  const head = `แถว ${String(p.rowNo).padStart(3)}  ${p.hit.name}`;
  if (!p.changes.length) {
    console.log(`  = ${head} — ตรงกันอยู่แล้ว`);
  } else {
    changed++;
    console.log(`  ~ ${head}${p.by !== "id" ? `  (จับคู่ด้วย${p.by})` : ""}`);
    for (const c of p.changes) console.log(`        ${c}`);
  }
  for (const n of p.note) console.log(`        ⚠ ${n}`);
}

if (problems.length) {
  console.log(`\n⊘ ข้าม ${problems.length} แถว:`);
  for (const m of problems) console.log(`  ${m}`);
}
const untouched = techs.filter((t) => !inFile.has(t.id));
if (untouched.length) {
  console.log(`\nช่างที่ไม่อยู่ในไฟล์ — ไม่แตะต้อง (${untouched.length} คน):`);
  console.log("  " + untouched.map((t) => t.name).join(" · "));
}

console.log(
  `\nสรุป: ช่างในไฟล์ ${plan.length + problems.length} แถว · เปลี่ยน ${changed} · ตรงกันอยู่แล้ว ${plan.length - changed} · ข้าม ${problems.length}`
);

if (!APPLY) {
  console.log(changed || newTeams.length
    ? "\nยังไม่ได้เขียนอะไรลงฐานข้อมูล — ตรวจรายการข้างบนแล้วรันซ้ำด้วย --apply"
    : "\nไม่มีอะไรต้องเปลี่ยน");
  process.exit(0);
}

// ---------------------------------------------------------------------------
//  Write
// ---------------------------------------------------------------------------

let failed = 0;
let written = 0;

// Teams first — a technician cannot point at one that is not there yet. Only
// teams a changing row actually needs are created.
const needed = new Set(plan.filter((p) => p.changes.length && p.want.team?.isNew).map((p) => p.want.team));
for (const t of needed) {
  const { data, error } = await sb
    .from("technician_teams")
    .insert({ org_id: org.id, name: t.name, position: t.position })
    .select("id")
    .single();
  if (error) {
    console.error(`  ✗ สร้างทีม “${t.name}” ไม่ได้: ${error.message}`);
    t.failed = true;
    failed++;
    continue;
  }
  t.id = data.id;
  console.log(`  ✓ สร้างทีม “${t.name}”`);
}

for (const p of plan) {
  if (!p.changes.length) continue;
  if (p.want.team?.failed) {
    console.error(`  ✗ ${p.hit.name} — ข้าม เพราะสร้างทีม “${p.want.team.name}” ไม่สำเร็จ`);
    failed++;
    continue;
  }
  // Only what differs, and never user_id.
  const payload = {};
  for (const k of ["name", "nickname", "phone", "email", "active", "skills", "certifications"]) {
    if (!(k in p.want)) continue;
    const a = p.want[k];
    const b = p.hit[k];
    // Skills and certificates are a set: the same values in another order is no change.
    const differs = Array.isArray(a) ? !sameSet(a, b ?? []) : typeof a === "string" || a === null ? clean(a) !== clean(b) : a !== b;
    if (differs) payload[k] = a;
  }
  if ("team_id" in p.want) {
    const teamId = p.want.team ? p.want.team.id : null;
    if (teamId !== p.hit.team_id) payload.team_id = teamId;
  }
  if (!Object.keys(payload).length) continue;

  const { data, error } = await sb
    .from("technicians")
    .update(payload)
    .eq("id", p.hit.id)
    .eq("org_id", org.id)
    .select("id");
  if (error || !data?.length) {
    console.error(`  ✗ ${p.hit.name}: ${error?.message ?? "ไม่พบแถวที่จะอัปเดต"}`);
    failed++;
    continue;
  }
  written++;
}

console.log(`\nบันทึกแล้ว ${written} คน${failed ? ` · ผิดพลาด ${failed}` : ""}`);
process.exit(failed ? 1 : 0);
