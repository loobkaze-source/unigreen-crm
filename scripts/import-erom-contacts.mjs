/**
 * Puts the EROM (district engineers) and the stations each looks after into the CRM.
 *
 *   node scripts/import-erom-contacts.mjs            what it would do
 *   node scripts/import-erom-contacts.mjs --apply    do it
 *
 * They are in import-data/erom-contacts.json and erom-sites.json (gitignored), never here:
 * this repository is public. Safe to re-run: a person is known by their
 * abbreviation, and an address typed in the CRM is never blanked.
 */
import { readFileSync } from "node:fs";
import { connect } from "./crm-connect.mjs";

const people = JSON.parse(
  readFileSync(new URL("../import-data/erom-contacts.json", import.meta.url), "utf8")
);
const sites = JSON.parse(
  readFileSync(new URL("../import-data/erom-sites.json", import.meta.url), "utf8")
);
const { sb, org } = await connect();
const must = ({ data, error }) => {
  if (error) throw new Error(error.message);
  return data;
};
const have = new Map(
  must(await sb.from("erom_contacts").select("id, abbr, email").eq("org_id", org.id)).map((c) => [c.abbr, c])
);
for (const p of people) {
  const old = have.get(p.abbr);
  const email = old?.email || p.email || null;
  console.log(`${old ? "ปรับ" : "เพิ่ม"} ${p.abbr} ${p.name} ${email ?? "(ยังไม่มีอีเมล)"}`);
  if (!process.argv.includes("--apply")) continue;
  const row = { org_id: org.id, name: p.name, abbr: p.abbr, email };
  must(old ? await sb.from("erom_contacts").update(row).eq("id", old.id) : await sb.from("erom_contacts").insert(row));
}
console.log(`สถานี ${sites.length} แห่ง`);
if (process.argv.includes("--apply")) {
  const ids = new Map(
    must(await sb.from("erom_contacts").select("id, abbr").eq("org_id", org.id)).map((c) => [c.abbr, c.id])
  );
  const rows = sites.map((s) => ({ org_id: org.id, gsd_id: s.gsd_id, erom_id: ids.get(s.abbr) }));
  must(await sb.from("erom_sites").upsert(rows, { onConflict: "org_id,gsd_id" }));
  console.log("บันทึกแล้ว");
} else console.log("ยังไม่ได้บันทึก — ใส่ --apply เพื่อบันทึก");
