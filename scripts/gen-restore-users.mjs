// Writes the two SQL files that prepare a NEW Supabase project for a restore:
//
//   backups/schema-all.sql     every migration joined, in order
//   backups/restore-users.sql  the login accounts, and the restore_mode() helper
//
// Run:  node scripts/gen-restore-users.mjs <tempPassword> [--backup <file>]
//
// Auth users must be recreated with their ORIGINAL uuids, otherwise every
// owner_id / supporter_id / user_id in the restored data would dangle. The
// Supabase admin API cannot set a user id, so this has to be SQL.
//
// Password hashes are NOT in the JSON backup (they live in auth.users, which
// the REST API doesn't expose), so everyone gets the same temp password and
// restore.mjs flags them must_change_password: the app forces a reset at
// /set-password on first login. The password has no default because this repo
// is public.
//
// Profiles, the organization and memberships are restored by restore.mjs with
// all the other tables. Output is gitignored: it contains real emails.
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";
import { BACKUP_DIR, loadBackup } from "./restore-common.mjs";

const TEMP_PW = process.argv[2];
if (!TEMP_PW || TEMP_PW.startsWith("--") || TEMP_PW.length < 8) {
  console.error("give a temporary password of 8 characters or more: node scripts/gen-restore-users.mjs <tempPassword>");
  process.exit(1);
}

const { file: path, backup: b } = loadBackup();
const file = basename(path);

const MIGRATIONS = fileURLToPath(new URL("../supabase/migrations", import.meta.url));
const migrations = readdirSync(MIGRATIONS).filter((f) => f.endsWith(".sql")).sort();
const sql = migrations.map((f) => ({ f, text: readFileSync(join(MIGRATIONS, f), "utf8").replace(/\r\n/g, "\n") }));
// The SQL Editor runs a whole file as one transaction, and a new enum value
// cannot be used until it is committed, so commit after every migration.
writeFileSync(join(BACKUP_DIR, "schema-all.sql"), sql.map(({ f, text }) => `-- ==== ${f} ====\n${text}\ncommit;\n`).join("\n"), "utf8");

// The newest definition of the signup trigger function, to put back at the end.
const signup = sql
  .flatMap(({ text }) => text.match(/create or replace function public\.handle_new_user\(\)[\s\S]*?\$\$[\s\S]*?\$\$;/gi) ?? [])
  .pop();
if (!signup) throw new Error("handle_new_user was not found in the migrations");

/** Single-quote a value for SQL, or NULL. */
const q = (v) => (v == null ? "NULL" : `'${String(v).replace(/'/g, "''")}'`);

const users = b.tables.profiles ?? [];

const out = [];
out.push(`-- Generated from ${file} by scripts/gen-restore-users.mjs`);
out.push(`-- Temp password for EVERY account: ${TEMP_PW}  (forced change on first login)`);
out.push(`-- Run this in the SQL Editor of the NEW project, AFTER schema-all.sql.`);
out.push(``);
out.push(`set search_path = public, extensions, auth;`);
out.push(``);
out.push(`-- The signup trigger would reject these inserts (invite-only). It cannot be`);
out.push(`-- disabled: auth.users is owned by supabase_auth_admin (42501 must be owner).`);
out.push(`-- Its FUNCTION is ours, so swap it for a no-op and put it back at the end.`);
out.push(`create or replace function public.handle_new_user()`);
out.push(`returns trigger language plpgsql security definer set search_path = public as $$`);
out.push(`begin`);
out.push(`  return new;`);
out.push(`end; $$;`);
out.push(``);

out.push(`-- ---- auth users ----------------------------------------------------`);
for (const u of users) {
  out.push(`insert into auth.users (
  instance_id, id, aud, role, email, encrypted_password,
  email_confirmed_at, created_at, updated_at,
  raw_app_meta_data, raw_user_meta_data,
  confirmation_token, recovery_token, email_change_token_new, email_change
) values (
  '00000000-0000-0000-0000-000000000000', ${q(u.id)}, 'authenticated', 'authenticated',
  ${q((u.email || "").toLowerCase())}, crypt(${q(TEMP_PW)}, gen_salt('bf')),
  now(), ${q(u.created_at)}, now(),
  '{"provider":"email","providers":["email"]}'::jsonb,
  jsonb_build_object('full_name', ${q(u.full_name)}),
  '', '', '', ''
) on conflict (id) do nothing;`);
  out.push(`insert into auth.identities (
  provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at
) values (
  ${q(u.id)}, ${q(u.id)},
  jsonb_build_object('sub', ${q(u.id)}, 'email', ${q((u.email || "").toLowerCase())}),
  'email', now(), now(), now()
) on conflict do nothing;`);
  out.push(``);
}

out.push(`-- ---- put the real signup trigger function back ----------------------`);
out.push(signup);
out.push(``);
out.push(`-- ---- restore_mode: used by restore.mjs, service role only -------------`);
out.push(`-- true  = our triggers off, and audit_log takes the ids it is given`);
out.push(`-- false = everything back to normal`);
out.push(`create or replace function public.restore_mode(enabled boolean)
returns void language plpgsql security definer set search_path = public as $$
declare
  t text;
begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I %s trigger user', t, case when enabled then 'disable' else 'enable' end);
  end loop;
  if enabled then
    alter table public.audit_log alter column id set generated by default;
  else
    alter table public.audit_log alter column id set generated always;
    perform setval(pg_get_serial_sequence('public.audit_log', 'id'),
                   (select coalesce(max(id), 0) + 1 from public.audit_log), false);
  end if;
end; $$;`);
out.push(`revoke all on function public.restore_mode(boolean) from public, anon, authenticated;`);
out.push(`grant execute on function public.restore_mode(boolean) to service_role;`);
out.push(`notify pgrst, 'reload schema';`);
out.push(``);
out.push(`-- Expect ${users.length} users, ${users.length} identities, and signup_restored = true.`);
out.push(`select
  (select count(*) from auth.users)      as users,
  (select count(*) from auth.identities) as identities,
  (select pg_get_functiondef('public.handle_new_user()'::regprocedure)
          like '%invite_required%')      as signup_restored;`);

const dest = join(BACKUP_DIR, "restore-users.sql");
writeFileSync(dest, out.join("\n"), "utf8");
console.log(`source backup : ${file}`);
console.log(`migrations    : ${migrations.length} (last: ${migrations.at(-1)})`);
console.log(`users         : ${users.length}`);
console.log(`\n-> ${join(BACKUP_DIR, "schema-all.sql")}\n-> ${dest}`);
