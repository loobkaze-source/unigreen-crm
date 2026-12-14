/**
 * Writes the blank Excel template for importing technicians' days off
 * (holidays and leave) on ปฏิทินช่าง, to public/templates/, where the page
 * offers it for download.
 *
 *   node scripts/gen-days-off-template.mjs
 *
 * The headers must match DAYS_OFF_HEADERS in src/lib/days-off.ts, which reads
 * the file back. Kept out of gen-import-templates.mjs: this one is imported in
 * the app, not by a script.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { buildTemplateWorkbook } from "./import-workbook.mjs";

const spec = {
  title: "นำเข้าวันหยุดและวันลาของช่าง (ปฏิทินช่าง)",
  table: "public.technician_days_off",
  intro: [
    "กรอกในชีต “ข้อมูล” — แถวที่ 1 เป็นหัวคอลัมน์ ห้ามแก้ชื่อหัว · 1 แถว = วันหยุดหรือวันลา 1 ช่วง",
    "ช่อง “ช่าง” เว้นว่าง (หรือพิมพ์ ทุกคน) = วันหยุดของทุกคน เช่น วันหยุดบริษัท วันหยุดนักขัตฤกษ์",
    "ใส่ชื่อช่าง = วันลาของคนนั้น · หลายคนลาพร้อมกันใส่ในช่องเดียวคั่นด้วยจุลภาค เช่น ต้อง, หนุ่ม",
    "ชื่อช่าง: ใช้ชื่อ-นามสกุล ชื่อเล่น หรือชื่อต้น — ถ้าชื่อเล่นซ้ำกันหลายคน ระบบจะไม่เดา ให้ใส่ชื่อ-นามสกุลแทน",
    "วันที่: พิมพ์แบบ วว-ดด-ปปปป เช่น 13-04-2026 หรือ 13-04-2569 (พ.ศ. ก็ได้) · ช่องวันที่ตั้งเป็น Text ไว้แล้ว",
    "นำเข้า: หน้าปฏิทินช่าง → ปุ่ม “วันหยุด/วันลา” → เลือกไฟล์ → ตรวจรายการ → บันทึก · นำเข้าไฟล์เดิมซ้ำ รายการที่มีอยู่แล้วจะไม่ถูกเพิ่มซ้ำ",
  ],
  cols: [
    { key: "วันที่เริ่ม", req: true, type: "วันที่ (วว-ดด-ปปปป)", width: 16, fmt: "text",
      desc: "วันแรกที่หยุด/ลา เช่น 13-04-2026 — ปี พ.ศ. ก็ได้ (13-04-2569)" },
    { key: "วันที่สิ้นสุด", type: "วันที่ (วว-ดด-ปปปป)", width: 16, fmt: "text",
      desc: "วันสุดท้าย (นับรวมวันนั้นด้วย) · เว้นว่าง = หยุดวันเดียว · ช่วงหนึ่งยาวได้ไม่เกิน 31 วัน" },
    { key: "รายการ", type: "ข้อความ", width: 30,
      desc: "ชื่อวันหยุดหรือเหตุผลการลา เช่น วันสงกรานต์, ลาป่วย, ลาพักร้อน — แสดงในปฏิทิน" },
    { key: "ช่าง", type: "ข้อความ", width: 30,
      desc: "เว้นว่าง = ทุกคน (วันหยุด) · ใส่ชื่อ = วันลาของคนนั้น · หลายคนคั่นด้วยจุลภาค" },
  ],
  examples: [
    ["01-01-2027", "", "วันขึ้นปีใหม่", ""],
    ["13-04-2027", "16-04-2027", "วันสงกรานต์", "ทุกคน"],
    ["05-05-2027", "", "ลาป่วย", "หนุ่ม"],
    ["10-05-2570", "14-05-2570", "ลาพักร้อน", "ต้อง, สันติภาพ กันทา"],
  ],
};

const out = new URL("../public/templates/", import.meta.url);
mkdirSync(out, { recursive: true });
const file = new URL("technician-days-off.xlsx", out);
writeFileSync(file, buildTemplateWorkbook(spec));
console.log("wrote", file.pathname);
