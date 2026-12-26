/**
 * Kilometres from Bangkok to each province, as Customer Service has them on
 * the sheet they price travel from. Province names are thai-region.ts's.
 */
export const KM_FROM_BANGKOK: Record<string, number> = {
  // กรุงเทพฯ-ปริมณฑล
  กรุงเทพมหานคร: 0, นครปฐม: 56, นนทบุรี: 20, ปทุมธานี: 46, สมุทรปราการ: 29, สมุทรสาคร: 36,
  // กลาง
  กำแพงเพชร: 358, ชัยนาท: 194, นครนายก: 107, นครสวรรค์: 240, พระนครศรีอยุธยา: 76, พิจิตร: 344,
  พิษณุโลก: 377, เพชรบูรณ์: 346, ลพบุรี: 153, สมุทรสงคราม: 72, สิงห์บุรี: 142, สุโขทัย: 427,
  สุพรรณบุรี: 100, สระบุรี: 107, อ่างทอง: 105, อุทัยธานี: 219,
  // ตะวันตก
  กาญจนบุรี: 128, ตาก: 426, ประจวบคีรีขันธ์: 281, เพชรบุรี: 123, ราชบุรี: 100,
  // ตะวันออก
  จันทบุรี: 245, ฉะเชิงเทรา: 82, ชลบุรี: 81, ตราด: 315, ปราจีนบุรี: 136, ระยอง: 179, สระแก้ว: 237,
  // เหนือ
  เชียงราย: 785, เชียงใหม่: 696, น่าน: 668, พะเยา: 691, แพร่: 551, แม่ฮ่องสอน: 924, ลำปาง: 599,
  ลำพูน: 670, อุตรดิตถ์: 491,
  // ตะวันออกเฉียงเหนือ
  กาฬสินธุ์: 519, ขอนแก่น: 449, ชัยภูมิ: 342, นครพนม: 740, นครราชสีมา: 259, บึงกาฬ: 751,
  บุรีรัมย์: 383, มหาสารคาม: 475, มุกดาหาร: 642, ยโสธร: 531, ร้อยเอ็ด: 512, เลย: 520, สกลนคร: 647,
  สุรินทร์: 426, ศรีสะเกษ: 531, หนองคาย: 615, หนองบัวลำภู: 577, อุดรธานี: 564, อุบลราชธานี: 592,
  อำนาจเจริญ: 585,
  // ใต้
  กระบี่: 814, ชุมพร: 463, ตรัง: 828, นครศรีธรรมราช: 780, นราธิวาส: 1149, ปัตตานี: 1055, พังงา: 788,
  พัทลุง: 840, ภูเก็ต: 862, ระนอง: 568, สตูล: 973, สงขลา: 950, สุราษฎร์ธานี: 644, ยะลา: 1084,
};

/** Covered by the flat charge (4.1) alone. นครปฐม is one of them on this
 *  sheet, though not in the dispatch zones. */
const METRO = new Set(["กรุงเทพมหานคร", "นครปฐม", "นนทบุรี", "ปทุมธานี", "สมุทรปราการ", "สมุทรสาคร"]);

/** Kilometres the flat charge already covers. */
export const FREE_KM = 50;

/** What is charged by the kilometre (4.2) for a job there; null for none. */
export function chargedKm(province: string): { km: number; charged: number; note: string } | null {
  const km = KM_FROM_BANGKOK[province];
  if (!km || METRO.has(province) || km <= FREE_KM) return null;
  const charged = km - FREE_KM;
  return { km, charged, note: `กรุงเทพฯ-${province} ${km} กม. (${km}-${FREE_KM}= ${charged}km.)` };
}
