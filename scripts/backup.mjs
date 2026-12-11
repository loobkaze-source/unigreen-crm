// Full data backup -> JSON. Run: node scripts/backup.mjs
// Needs SUPABASE_SERVICE_ROLE_KEY in .env.local. Output goes to backups/ in the
// repo (gitignored). Covers every database table; it does not cover uploaded
// files (Storage) or login accounts (auth.users).
//
// The tables come from the live database rather than a list kept here, so a
// migration that adds one cannot be forgotten. Any read error, or a table that
// comes back short, stops the run: a backup with a hole in it is worse than none.
import { writeFileSync, mkdirSync, statSync, renameSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { connect } from "./crm-connect.mjs";

const PAGE = 1000;
const OUT_DIR = fileURLToPath(new URL("../backups", import.meta.url));

const { sb, url } = await connect();

/** Every table the API exposes, with its primary key columns. */
async function listTables() {
  const key = sb.supabaseKey;
  const res = await fetch(`${url}/rest/v1/`, {
    headers: { apikey: key, Authorization: `Bearer ${key}` },
  });
  if (!res.ok) throw new Error(`could not list the tables: HTTP ${res.status}`);
  const { definitions } = await res.json();
  const tables = Object.entries(definitions ?? {}).map(([name, def]) => ({
    name,
    pk: Object.entries(def.properties ?? {})
      .filter(([, p]) => p.description?.includes("<pk/>"))
      .map(([col]) => col),
  }));
  if (!tables.length) throw new Error("the database listed no tables");
  return tables.sort((a, b) => a.name.localeCompare(b.name));
}

async function readTable({ name, pk }) {
  const { count, error: countError } = await sb.from(name).select("*", { count: "exact", head: true });
  if (countError || count == null) throw new Error(`${name}: ${countError?.message || "could not count rows"}`);
  const rows = [];
  for (let from = 0; ; from += PAGE) {
    let q = sb.from(name).select("*");
    // Without a fixed order, pages can overlap and skip rows.
    for (const col of pk) q = q.order(col, { ascending: true });
    const { data, error } = await q.range(from, from + PAGE - 1);
    if (error) throw new Error(`${name}: ${error.message}`);
    rows.push(...data);
    if (data.length < PAGE) break;
  }
  if (rows.length < count) throw new Error(`${name}: read ${rows.length} of ${count} rows`);
  const unique = new Set(rows.map((r) => JSON.stringify(pk.map((c) => r[c]))));
  if (pk.length && unique.size !== rows.length) throw new Error(`${name}: the same row was read twice, run it again`);
  return rows;
}

const out = { exported_at: new Date().toISOString(), source: url, tables: {} };
let total = 0;
for (const table of await listTables()) {
  // A view is derived from tables already being saved.
  if (!table.pk.length) {
    console.log(`  ${table.name}: skipped (no primary key)`);
    continue;
  }
  const rows = await readTable(table);
  out.tables[table.name] = rows;
  total += rows.length;
  console.log(`  ${table.name}: ${rows.length}`);
}

mkdirSync(OUT_DIR, { recursive: true });
const stamp = out.exported_at.replace(/[:.]/g, "-").slice(0, 19);
const file = join(OUT_DIR, `unicloud-backup-${stamp}.json`);
writeFileSync(`${file}.part`, JSON.stringify(out, null, 2), "utf8");
renameSync(`${file}.part`, file);
console.log(`\n✅ ${total} rows, ${Object.keys(out.tables).length} tables, ${(statSync(file).size / 1e6).toFixed(1)} MB -> ${file}`);
