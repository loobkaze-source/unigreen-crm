// Shared by gen-restore-users.mjs, restore.mjs and verify-restore.mjs.
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createClient } from "@supabase/supabase-js";

export const BACKUP_DIR = fileURLToPath(new URL("../backups", import.meta.url));
export const FILES_DIR = join(BACKUP_DIR, "files");
export const PAGE = 1000;

/** The value after a flag, e.g. arg("--env"). */
export function arg(name) {
  const i = process.argv.indexOf(name);
  if (i < 0) return null;
  const v = process.argv[i + 1];
  if (!v || v.startsWith("--")) throw new Error(`${name} needs a value`);
  return v;
}

/** The backup named by --backup, or the newest one in backups/. */
export function loadBackup() {
  const file = arg("--backup")
    ? resolve(arg("--backup"))
    : readdirSync(BACKUP_DIR)
        .filter((f) => f.startsWith("unicloud-backup-") && f.endsWith(".json"))
        .sort()
        .map((f) => join(BACKUP_DIR, f))
        .pop();
  if (!file) throw new Error("no backup found, run: node scripts/backup.mjs");
  return { file, backup: JSON.parse(readFileSync(file, "utf8")) };
}

/**
 * The project to restore into, from the env file given with --env. There is no
 * default on purpose: .env.local normally points at the live database.
 */
export function connectTarget() {
  const path = arg("--env");
  if (!path) throw new Error("say which project to restore into: --env <env file of the NEW project>");
  const env = Object.fromEntries(
    readFileSync(resolve(path), "utf8")
      .split(/\r?\n/)
      .filter((l) => l && !l.startsWith("#") && l.includes("="))
      .map((l) => [l.slice(0, l.indexOf("=")).trim(), l.slice(l.indexOf("=") + 1).trim()])
  );
  const url = env.NEXT_PUBLIC_SUPABASE_URL;
  const key = env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key || key.startsWith("your-"))
    throw new Error(`${path} must hold NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY`);
  return { url, key, sb: createClient(url, key, { auth: { persistSession: false } }) };
}

export const sameProject = (a, b) => new URL(a).host === new URL(b).host;

/** Tables of the target: primary key columns and foreign keys to other tables. */
export async function readSchema({ url, key }) {
  const res = await fetch(`${url}/rest/v1/`, { headers: { apikey: key, Authorization: `Bearer ${key}` } });
  if (!res.ok) throw new Error(`could not read the target's tables: HTTP ${res.status}`);
  const { definitions } = await res.json();
  const schema = {};
  for (const [name, def] of Object.entries(definitions ?? {})) {
    const cols = Object.entries(def.properties ?? {});
    const pk = cols.filter(([, p]) => p.description?.includes("<pk/>")).map(([c]) => c);
    if (!pk.length) continue; // a view
    const fks = cols.flatMap(([column, p]) => {
      const m = p.description?.match(/<fk table='([^']+)'/);
      return m ? [{ column, table: m[1], required: def.required?.includes(column) ?? false }] : [];
    });
    schema[name] = { pk, fks };
  }
  return schema;
}

/** The files saved by backup-files.mjs: [{ bucket, path, file, size, etag, type }]. */
export function loadFiles() {
  const manifest = join(FILES_DIR, "manifest.json");
  if (!existsSync(manifest)) return [];
  return Object.entries(JSON.parse(readFileSync(manifest, "utf8"))).map(([k, v]) => ({
    bucket: k.slice(0, k.indexOf("/")),
    path: k.slice(k.indexOf("/") + 1),
    file: join(FILES_DIR, k),
    ...v,
  }));
}

/** Runs fn over items, n at a time. */
export async function pool(items, n, fn) {
  const queue = [...items];
  await Promise.all(
    Array.from({ length: n }, async () => {
      while (queue.length) await fn(queue.shift());
    })
  );
}
