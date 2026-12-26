// Restores a backup (every table, and every uploaded file) into a NEW, prepared
// Supabase project. The full order is in HANDOFF.md, "Restoring a backup":
//
//   node scripts/gen-restore-users.mjs <tempPassword>
//   new project, SQL Editor: backups/schema-all.sql, then backups/restore-users.sql
//   node scripts/restore.mjs --env <new project's env file>             dry run
//   node scripts/restore.mjs --env <new project's env file> --confirm   writes
//   node scripts/verify-restore.mjs --env <new project's env file>
//
// --backup <file> picks a backup other than the newest one.
//
// It refuses to write to the project the backup came from. It also needs the
// restore_mode() function that restore-users.sql creates, which a live project
// does not have. restore_mode turns the triggers off, so that rows go back
// exactly as saved: no new job numbers, no audit entries, no copied warranties.
import { readFileSync } from "node:fs";
import { connectTarget, loadBackup, loadFiles, pool, readSchema, sameProject } from "./restore-common.mjs";

const CONFIRM = process.argv.includes("--confirm");
const CHUNK = 500;

const { file, backup } = loadBackup();
const target = connectTarget();
const { sb } = target;
const files = loadFiles();

console.log(`backup : ${file}`);
console.log(`from   : ${backup.source}`);
console.log(`target : ${target.url}`);
console.log(CONFIRM ? "mode   : WRITE\n" : "mode   : dry run (pass --confirm to write)\n");

if (sameProject(target.url, backup.source)) {
  console.error("REFUSING: the target is the project this backup was taken from. Restore into a new project.");
  process.exit(1);
}

const schema = await readSchema(target);
const names = Object.keys(backup.tables);
const unknown = names.filter((t) => !schema[t]);
if (unknown.length) {
  console.error(`STOP: the target has no table ${unknown.join(", ")}. Run an up to date schema-all.sql there first.`);
  process.exit(1);
}

// Parents before children. Where tables point at each other (a team has a
// leader, a technician has a team) an optional column is left empty at first
// and filled in by a second pass.
const order = [];
const later = {};
const left = new Set(names);
const waiting = (t) => schema[t].fks.filter((f) => left.has(f.table) && f.table !== t);
/** Whether `from` leads to `to` through tables that are still waiting. */
function reaches(from, to, seen = new Set()) {
  if (from === to) return true;
  if (seen.has(from)) return false;
  seen.add(from);
  return waiting(from).some((f) => reaches(f.table, to, seen));
}
while (left.size) {
  let next = [...left].filter((t) => !waiting(t).length);
  if (!next.length) {
    // Only a table inside the loop itself may be split, and only on optional columns.
    const t = [...left].find((x) => waiting(x).every((f) => !f.required && reaches(f.table, x)));
    if (!t) throw new Error(`these tables need each other: ${[...left].join(", ")}`);
    later[t] = waiting(t).map((f) => f.column);
    next = [t];
  }
  for (const t of next) {
    order.push(t);
    left.delete(t);
  }
}
// A row can also point at a later row of its own table.
for (const t of names) {
  const own = schema[t].fks.filter((f) => f.table === t && !f.required).map((f) => f.column);
  if (own.length) later[t] = [...(later[t] ?? []), ...own];
}

async function upsert(table, rows) {
  const onConflict = schema[table].pk.join(",");
  for (let i = 0; i < rows.length; i += CHUNK) {
    const { error } = await sb.from(table).upsert(rows.slice(i, i + CHUNK), { onConflict });
    if (error) throw new Error(`${table}, rows from ${i}: ${error.message}`);
  }
}

if (!CONFIRM) {
  for (const t of order)
    console.log(`  ${t}: would insert ${backup.tables[t].length}${later[t] ? ` (then ${later[t].join(", ")})` : ""}`);
  console.log(`\nfiles: would upload ${files.length}\n\nNothing was written.`);
  process.exit(0);
}

const on = await sb.rpc("restore_mode", { enabled: true });
if (on.error) {
  console.error(`STOP: this project is not prepared for a restore, run backups/restore-users.sql there first.\n(${on.error.message})`);
  process.exit(1);
}

let failed = 0;
try {
  for (const t of order) {
    let rows = backup.tables[t];
    // Everyone signs in with the temporary password once, then picks a new one.
    if (t === "profiles") rows = rows.map((r) => ({ ...r, must_change_password: true }));
    const empty = Object.fromEntries((later[t] ?? []).map((c) => [c, null]));
    await upsert(t, later[t] ? rows.map((r) => ({ ...r, ...empty })) : rows);
    console.log(`  ${t}: ${rows.length}`);
  }
  for (const t of Object.keys(later)) {
    await upsert(t, backup.tables[t]);
    console.log(`  ${t}: filled in ${later[t].join(", ")}`);
  }
} catch (e) {
  failed++;
  console.log(`  FAILED ${e.message}`);
} finally {
  // Always put the triggers back, also after a failure.
  const off = await sb.rpc("restore_mode", { enabled: false });
  if (off.error) {
    failed++;
    console.log(`  TRIGGERS ARE STILL OFF: ${off.error.message}\n  In the SQL Editor run: select public.restore_mode(false);`);
  }
}

if (!failed) {
  let done = 0;
  await pool(files, 8, async (f) => {
    try {
      const { error } = await sb.storage
        .from(f.bucket)
        .upload(f.path, readFileSync(f.file), { upsert: true, contentType: f.type });
      if (error) throw error;
      done++;
    } catch (e) {
      failed++;
      console.log(`  FAILED ${f.bucket}/${f.path}: ${e.message}`);
    }
  });
  console.log(`\nfiles: ${done} of ${files.length} uploaded`);
}

console.log(failed ? `\n⚠️  ${failed} step(s) failed, see above. Fix it and run again: it is safe to repeat.` : "\n✅ done, now run verify-restore.mjs");
process.exit(failed ? 1 : 0);
