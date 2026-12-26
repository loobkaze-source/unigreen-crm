// Backup of every uploaded file (Supabase Storage) -> backups/files/<bucket>/<path>.
// The companion of backup.mjs, which saves the tables but not the files.
//
//   node scripts/backup-files.mjs --list   counts and sizes only, downloads nothing
//   node scripts/backup-files.mjs          downloads what is new or changed
//
// Only reads from Supabase. Safe to stop and run again: files already saved are
// skipped. A file deleted in the app stays in the backup.
import { mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { dirname, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { connect } from "./crm-connect.mjs";

const LIST_ONLY = process.argv.includes("--list");
const OUT_DIR = fileURLToPath(new URL("../backups/files", import.meta.url));
const MANIFEST = resolve(OUT_DIR, "manifest.json");
const PAGE = 1000;
const PARALLEL = 8;
const TRIES = 3;

const { sb } = await connect();

/** Runs fn over a queue that may grow while it runs, PARALLEL at a time. */
async function pool(queue, fn) {
  let active = 0;
  await new Promise((done, fail) => {
    const next = () => {
      if (!queue.length && !active) return done();
      while (queue.length && active < PARALLEL) {
        active++;
        fn(queue.shift()).then(() => { active--; next(); }, fail);
      }
    };
    next();
  });
}

async function retry(label, fn) {
  for (let n = 1; ; n++) {
    try {
      return await fn();
    } catch (e) {
      if (n === TRIES) throw new Error(`${label}: ${e.message}`);
      await new Promise((r) => setTimeout(r, 500 * n));
    }
  }
}

async function listBucket(bucket) {
  const files = [];
  const folders = [""];
  await pool(folders, async (prefix) => {
    for (let offset = 0; ; offset += PAGE) {
      const data = await retry(`${bucket}/${prefix}`, async () => {
        const r = await sb.storage.from(bucket).list(prefix, {
          limit: PAGE, offset, sortBy: { column: "name", order: "asc" },
        });
        if (r.error) throw r.error;
        return r.data;
      });
      for (const o of data) {
        const path = prefix ? `${prefix}/${o.name}` : o.name;
        if (o.id === null) folders.push(path);
        else files.push({ bucket, path, size: o.metadata?.size, etag: o.metadata?.eTag, type: o.metadata?.mimetype });
      }
      if (data.length < PAGE) break;
    }
  });
  return files;
}

const sizeOnDisk = (file) => statSync(file, { throwIfNoEntry: false })?.size;

function localPath({ bucket, path }) {
  const full = resolve(OUT_DIR, bucket, path);
  if (!full.startsWith(resolve(OUT_DIR, bucket) + sep) || /[<>:"|?*]/.test(path))
    throw new Error(`${bucket}/${path}: this name cannot be saved on Windows`);
  return full;
}

const { data: buckets, error } = await sb.storage.listBuckets();
if (error) throw error;

const files = [];
for (const b of buckets) {
  const found = await listBucket(b.id);
  files.push(...found);
  const mb = found.reduce((n, f) => n + (f.size ?? 0), 0) / 1e6;
  console.log(`  ${b.id} (${b.public ? "public" : "private"}): ${found.length} files, ${mb.toFixed(1)} MB`);
}

// Rows in the database that point at a file which is not in Storage.
const have = new Set(files.map((f) => `${f.bucket}/${f.path}`));
for (const [table, bucket] of [["work_order_photos", "wo-photos"], ["case_attachments", "case-files"]]) {
  const missing = [];
  let rows = 0;
  for (let from = 0; ; from += PAGE) {
    const { data, error: e } = await sb.from(table).select("id, path").order("id").range(from, from + PAGE - 1);
    if (e) throw new Error(`${table}: ${e.message}`);
    rows += data.length;
    missing.push(...data.filter((r) => !have.has(`${bucket}/${r.path}`)));
    if (data.length < PAGE) break;
  }
  console.log(`  ${table}: ${rows} rows, ${missing.length} without a file in ${bucket}`);
  for (const r of missing.slice(0, 10)) console.log(`    ${r.id} -> ${r.path}`);
}

if (!LIST_ONLY) {
  mkdirSync(OUT_DIR, { recursive: true });
  let manifest = {};
  try {
    manifest = JSON.parse(readFileSync(MANIFEST, "utf8"));
  } catch (e) {
    if (e.code !== "ENOENT") throw e;
  }
  const saveManifest = () => {
    writeFileSync(`${MANIFEST}.part`, JSON.stringify(manifest, null, 1), "utf8");
    renameSync(`${MANIFEST}.part`, MANIFEST);
  };

  let saved = 0;
  let skipped = 0;
  const failed = [];
  await pool([...files], async (f) => {
    const key = `${f.bucket}/${f.path}`;
    try {
      const dest = localPath(f);
      if (f.etag && manifest[key]?.etag === f.etag && sizeOnDisk(dest) === f.size) {
        manifest[key].type = f.type;
        skipped++;
        return;
      }
      const buf = await retry(key, async () => {
        const r = await sb.storage.from(f.bucket).download(f.path);
        if (r.error) throw r.error;
        const b = Buffer.from(await r.data.arrayBuffer());
        if (f.size != null && b.length !== f.size) throw new Error(`got ${b.length} of ${f.size} bytes`);
        return b;
      });
      mkdirSync(dirname(dest), { recursive: true });
      writeFileSync(`${dest}.part`, buf);
      renameSync(`${dest}.part`, dest);
      manifest[key] = { etag: f.etag, size: buf.length, type: f.type };
      if (++saved % 100 === 0) {
        saveManifest();
        console.log(`  ... ${saved} saved`);
      }
    } catch (e) {
      failed.push(e.message);
    }
  });
  saveManifest();

  for (const m of failed) console.log(`  FAILED ${m}`);
  const onDisk = files.filter((f) => {
    try { return sizeOnDisk(localPath(f)) === f.size; } catch { return false; }
  }).length;
  console.log(`\n${saved} saved, ${skipped} already there, ${failed.length} failed`);
  console.log(`${onDisk === files.length ? "✅" : "⚠️ "} ${onDisk} of ${files.length} files on disk with the right size -> ${OUT_DIR}`);
  if (failed.length || onDisk !== files.length) process.exitCode = 1;
}
