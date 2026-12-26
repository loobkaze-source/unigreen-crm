/**
 * Puts Shell's contract price list into the products catalogue.
 *
 *   node scripts/import-shell-pricelist.mjs            what it would do
 *   node scripts/import-shell-pricelist.mjs --apply    do it
 *
 * The prices are in import-data/ (gitignored), never here: this repository is
 * public. Safe to re-run: an item is known by its source file and its number on
 * the list, so a second run updates it instead of adding another.
 */
import { readFileSync } from "node:fs";
import { connect } from "./crm-connect.mjs";

const FILE = new URL("../import-data/shell quotation/shell-pricelist.json", import.meta.url);
const SHELL_TAX_ID = "0100515042462";
const apply = process.argv.includes("--apply");

const { sb, org } = await connect();
const must = ({ data, error }) => {
  if (error) throw new Error(error.message);
  return data;
};

const shell = must(
  await sb.from("companies").select("id, name").eq("org_id", org.id).eq("tax_id", SHELL_TAX_ID)
);
if (shell.length !== 1) throw new Error(`พบบริษัท Shell ${shell.length} ราย — ต้องมี 1 ราย`);

const items = JSON.parse(readFileSync(FILE, "utf8"));
const key = (p) => `${p.source}|${p.list_code}`;
if (new Set(items.map(key)).size !== items.length) throw new Error("มีรายการซ้ำในไฟล์");

const have = new Map(
  must(
    await sb
      .from("products")
      .select("id, source, list_code")
      .eq("org_id", org.id)
      .eq("company_id", shell[0].id)
      .not("list_code", "is", null)
  ).map((p) => [key(p), p.id])
);
const row = (p) => ({ ...p, org_id: org.id, company_id: shell[0].id });
const fresh = items.filter((p) => !have.has(key(p)));
const known = items.filter((p) => have.has(key(p)));
console.log(`${shell[0].name}: เพิ่ม ${fresh.length} · ปรับ ${known.length}`);

if (!apply) {
  console.log("ยังไม่ได้บันทึก — ใส่ --apply เพื่อบันทึก");
} else {
  if (fresh.length) must(await sb.from("products").insert(fresh.map((p) => ({ ...row(p), active: true }))));
  for (const p of known) must(await sb.from("products").update(row(p)).eq("id", have.get(key(p))));
  console.log("บันทึกแล้ว");
}
