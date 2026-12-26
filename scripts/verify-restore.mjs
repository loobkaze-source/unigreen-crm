// Read-only: compares a restored project with the backup, value by value, and
// every uploaded file by checksum.
//
//   node scripts/verify-restore.mjs --env <restored project's env file> [--backup <file>]
//
// Run it before people start using the project: anything they change shows up
// here as a difference.
import { isDeepStrictEqual } from "node:util";
import { createHash } from "node:crypto";
import { connectTarget, loadBackup, loadFiles, PAGE, pool, readSchema } from "./restore-common.mjs";

const { file, backup } = loadBackup();
const target = connectTarget();
const { sb } = target;
console.log(`backup : ${file}\ntarget : ${target.url}\n`);

const schema = await readSchema(target);
let bad = 0;

await pool(Object.entries(backup.tables), 4, async ([t, rows]) => {
  if (!schema[t]) {
    bad++;
    console.log(`  ${t}: MISSING in the target`);
    return;
  }
  const { pk } = schema[t];
  const keyOf = (r) => JSON.stringify(pk.map((c) => r[c]));
  const got = new Map();
  for (let from = 0; ; from += PAGE) {
    let q = sb.from(t).select("*");
    for (const c of pk) q = q.order(c);
    const { data, error } = await q.range(from, from + PAGE - 1);
    if (error) throw new Error(`${t}: ${error.message}`);
    for (const r of data) got.set(keyOf(r), r);
    if (data.length < PAGE) break;
  }
  const missing = rows.filter((r) => !got.has(keyOf(r))).length;
  const columns = {};
  for (const r of rows) {
    const g = got.get(keyOf(r));
    if (!g) continue;
    for (const c of Object.keys(r)) {
      // The restore sets this one on purpose.
      const want = t === "profiles" && c === "must_change_password" ? true : r[c];
      if (!isDeepStrictEqual(g[c], want)) columns[c] = (columns[c] ?? 0) + 1;
    }
  }
  const extra = got.size - (rows.length - missing);
  const ok = !missing && !extra && !Object.keys(columns).length;
  if (!ok) bad++;
  console.log(
    `  ${t}: ${rows.length} ${ok ? "ok" : `DIFFERENT: ${missing} missing, ${extra} extra, changed values ${JSON.stringify(columns)}`}`
  );
});

const files = loadFiles();
let filesOk = 0;
await pool(files, 8, async (f) => {
  const { data, error } = await sb.storage.from(f.bucket).download(f.path);
  const md5 = error ? null : createHash("md5").update(Buffer.from(await data.arrayBuffer())).digest("hex");
  let type = data?.type;
  // Storage hands HTML out as plain text for safety, so ask what it has on record.
  if (data && f.type && type !== f.type) type = (await sb.storage.from(f.bucket).info(f.path)).data?.contentType;
  const typeOk = error || !f.type || type === f.type;
  if (md5 && md5 === f.etag?.replace(/"/g, "") && typeOk) filesOk++;
  else console.log(`  FILE ${f.bucket}/${f.path}: ${error ? error.message : typeOk ? "different content" : `type ${type}, not ${f.type}`}`);
});
console.log(`\nfiles: ${filesOk} of ${files.length} match`);

const fine = !bad && filesOk === files.length;
console.log(fine ? "\n✅ every row and file matches the backup" : `\n⚠️  ${bad} table(s) and ${files.length - filesOk} file(s) differ`);
process.exit(fine ? 0 : 1);
