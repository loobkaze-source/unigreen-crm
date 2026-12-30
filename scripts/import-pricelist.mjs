/**
 * Puts one customer's agreed price list into the products catalogue.
 *
 *   node scripts/import-pricelist.mjs shell|pttor            what it would do
 *   node scripts/import-pricelist.mjs shell|pttor --apply    do it
 *
 * The prices are in import-data/ (gitignored), never here: this repository is
 * public. Safe to re-run: an item is known by its source file and its number on
 * the list, so a second run updates it instead of adding another.
 */
import { readFileSync } from "node:fs";
import { connect } from "./crm-connect.mjs";

const LISTS = {
  shell: { file: "shell quotation/shell-pricelist.json", taxId: "0100515042462" },
  pttor: { file: "pttor quotation/pttor-pricelist.json", taxId: "0107561000013" },
};
const which = process.argv[2] ?? "";
if (!Object.hasOwn(LISTS, which)) throw new Error(`ระบุลูกค้า: ${Object.keys(LISTS).join(" | ")}`);
const list = LISTS[which];
const FILE = new URL(`../import-data/${list.file}`, import.meta.url);
const apply = process.argv.includes("--apply");

const { sb, org } = await connect();
const must = ({ data, error }) => {
  if (error) throw new Error(error.message);
  return data;
};

const customer = must(
  await sb.from("companies").select("id, name").eq("org_id", org.id).eq("tax_id", list.taxId)
);
if (customer.length !== 1) throw new Error(`พบบริษัท ${which} ${customer.length} ราย — ต้องมี 1 ราย`);

const items = JSON.parse(readFileSync(FILE, "utf8"));
const key = (p) => `${p.source}|${p.list_code}`;
if (new Set(items.map(key)).size !== items.length) throw new Error("มีรายการซ้ำในไฟล์");

const have = new Map(
  must(
    await sb
      .from("products")
      .select("id, source, list_code")
      .eq("org_id", org.id)
      .eq("company_id", customer[0].id)
      .not("list_code", "is", null)
  ).map((p) => [key(p), p.id])
);
const row = (p) => ({ ...p, org_id: org.id, company_id: customer[0].id });
const fresh = items.filter((p) => !have.has(key(p)));
const known = items.filter((p) => have.has(key(p)));
console.log(`${customer[0].name}: เพิ่ม ${fresh.length} · ปรับ ${known.length}`);

if (!apply) {
  console.log("ยังไม่ได้บันทึก — ใส่ --apply เพื่อบันทึก");
} else {
  if (fresh.length) must(await sb.from("products").insert(fresh.map((p) => ({ ...row(p), active: true }))));
  for (const p of known) must(await sb.from("products").update(row(p)).eq("id", have.get(key(p))));
  console.log("บันทึกแล้ว");
}
