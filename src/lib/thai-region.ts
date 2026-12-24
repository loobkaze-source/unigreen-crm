/**
 * Which province a site is in, and which region that makes it.
 *
 * Sites carry no province: it is somewhere in a free-text address, typed by
 * many hands ("อ.ฮอดเชียงใหม่", "Chanthaburi 22000", "จ.กรุงเทพฯ"). This reads
 * it back out. A site it cannot place is null — shown as ไม่ระบุพื้นที่, never
 * guessed into a region — and is fixed by writing the province in its address.
 *
 * Pure: no imports, so the server and scripts read addresses the same way.
 */

/**
 * UWS's own dispatch zones, not the geographic regions: the province list is
 * section 5 of "รหัสจ่ายงานช่างตามภาค" (draft 2 of 24-12-2026). So นครปฐม is CEN,
 * as are พิษณุโลก, สุโขทัย and เพชรบูรณ์. The EV SLA's กทม./ปริมณฑล (lib/sla.ts)
 * is a different list, with นครปฐม in it.
 */
export const REGIONS = [
  { value: "BKK", label: "BKK · กทม. และปริมณฑล" },
  { value: "CEN", label: "CEN · กลาง ตะวันตก" },
  { value: "EAS", label: "EAS · ตะวันออก" },
  { value: "NOR", label: "NOR · เหนือ" },
  { value: "ISN", label: "ISN · ตะวันออกเฉียงเหนือ" },
  { value: "SOU", label: "SOU · ใต้" },
] as const;
export type Region = (typeof REGIONS)[number]["value"];

/** Province, its postcode prefix, and its English spellings, by region. */
const TABLE: Record<Region, [name: string, post: string, ...en: string[]][]> = {
  BKK: [
    ["กรุงเทพมหานคร", "10", "bangkok", "krung thep"],
    ["นนทบุรี", "11", "nonthaburi"],
    ["สมุทรปราการ", "", "samut prakan"],
    ["สมุทรสาคร", "74", "samut sakhon"],
    ["ปทุมธานี", "12", "pathum thani"],
  ],
  CEN: [
    ["พิษณุโลก", "65", "phitsanulok"],
    ["สุโขทัย", "64", "sukhothai"],
    ["เพชรบูรณ์", "67", "phetchabun"],
    ["ชัยนาท", "17", "chai nat", "chainat"],
    ["อ่างทอง", "14", "ang thong"],
    ["สิงห์บุรี", "16", "sing buri", "singburi"],
    ["ลพบุรี", "15", "lopburi", "lop buri"],
    ["สระบุรี", "18", "saraburi"],
    ["พระนครศรีอยุธยา", "13", "ayutthaya"],
    ["สุพรรณบุรี", "72", "suphan buri", "suphanburi"],
    ["นครปฐม", "73", "nakhon pathom"],
    ["กาญจนบุรี", "71", "kanchanaburi"],
    ["ราชบุรี", "70", "ratchaburi"],
    ["เพชรบุรี", "76", "phetchaburi"],
    ["สมุทรสงคราม", "75", "samut songkhram"],
    ["ประจวบคีรีขันธ์", "77", "prachuap khiri khan"],
    ["นครนายก", "26", "nakhon nayok"],
  ],
  EAS: [
    ["ฉะเชิงเทรา", "24", "chachoengsao"],
    ["ปราจีนบุรี", "25", "prachin buri", "prachinburi"],
    ["สระแก้ว", "27", "sa kaeo"],
    ["ชลบุรี", "20", "chon buri", "chonburi"],
    ["ระยอง", "21", "rayong"],
    ["จันทบุรี", "22", "chanthaburi"],
    ["ตราด", "23", "trat"],
  ],
  NOR: [
    ["เชียงใหม่", "50", "chiang mai", "chiangmai"],
    ["ลำพูน", "51", "lamphun"],
    ["ลำปาง", "52", "lampang"],
    ["แม่ฮ่องสอน", "58", "mae hong son"],
    ["เชียงราย", "57", "chiang rai", "chiangrai"],
    ["พะเยา", "56", "phayao"],
    ["แพร่", "54", "phrae"],
    ["น่าน", "55", "nan"],
    ["อุตรดิตถ์", "53", "uttaradit"],
    ["ตาก", "63", "tak"],
    ["กำแพงเพชร", "62", "kamphaeng phet"],
    ["พิจิตร", "66", "phichit"],
    ["นครสวรรค์", "60", "nakhon sawan"],
    ["อุทัยธานี", "61", "uthai thani"],
  ],
  ISN: [
    ["อุดรธานี", "41", "udon thani"],
    ["ขอนแก่น", "40", "khon kaen"],
    ["นครราชสีมา", "30", "nakhon ratchasima", "korat"],
    ["เลย", "42", "loei"],
    ["กาฬสินธุ์", "46", "kalasin"],
    ["ชัยภูมิ", "36", "chaiyaphum"],
    ["หนองคาย", "43", "nong khai"],
    ["มหาสารคาม", "44", "maha sarakham"],
    ["บุรีรัมย์", "31", "buri ram", "buriram"],
    ["หนองบัวลำภู", "39", "nong bua lam phu", "nong bua lamphu"],
    ["ร้อยเอ็ด", "45", "roi et"],
    ["อำนาจเจริญ", "37", "amnat charoen"],
    ["บึงกาฬ", "38", "bueng kan"],
    ["อุบลราชธานี", "34", "ubon ratchathani"],
    ["สกลนคร", "47", "sakon nakhon"],
    ["ยโสธร", "35", "yasothon"],
    ["นครพนม", "48", "nakhon phanom"],
    ["ศรีสะเกษ", "33", "si sa ket", "sisaket"],
    ["มุกดาหาร", "49", "mukdahan"],
    ["สุรินทร์", "32", "surin"],
  ],
  SOU: [
    ["ชุมพร", "86", "chumphon"],
    ["ระนอง", "85", "ranong"],
    ["สุราษฎร์ธานี", "84", "surat thani"],
    ["พังงา", "82", "phang nga", "phangnga"],
    ["ภูเก็ต", "83", "phuket"],
    ["กระบี่", "81", "krabi"],
    ["นครศรีธรรมราช", "80", "nakhon si thammarat"],
    ["ตรัง", "92", "trang"],
    ["พัทลุง", "93", "phatthalung"],
    ["สงขลา", "90", "songkhla"],
    ["สตูล", "91", "satun"],
    ["ปัตตานี", "94", "pattani"],
    ["ยะลา", "95", "yala"],
    ["นราธิวาส", "96", "narathiwat"],
  ],
};

const REGION_OF = new Map<string, Region>();
const BY_POST = new Map<string, string>();
const NAMES: { find: RegExp; province: string }[] = [];

/**
 * Provinces whose names are also ordinary words or pieces of other names
 * (ตากสิน, แพร่หลาย, เมืองน่าน…): these count only standing on their own or
 * straight after จ. / จังหวัด / เมือง.
 */
const SHORT = new Set(["ตาก", "เลย", "แพร่", "น่าน", "ตราด", "ตรัง", "ยะลา", "สตูล", "ระนอง"]);
/** Other ways the same province gets written. */
const ALIAS: Record<string, string[]> = {
  กรุงเทพมหานคร: ["กรุงเทพ", "กทม"],
  พระนครศรีอยุธยา: ["อยุธยา"],
  นครราชสีมา: ["โคราช"],
  ฉะเชิงเทรา: ["แปดริ้ว"],
  ประจวบคีรีขันธ์: ["ประจวบ"],
  สุราษฎร์ธานี: ["สุราษ"],
  อุบลราชธานี: ["อุบล"],
  อุดรธานี: ["อุดร"],
};

for (const { value } of REGIONS) {
  for (const [province, post, ...en] of TABLE[value]) {
    REGION_OF.set(province, value);
    if (post) BY_POST.set(post, province);
    for (const n of [province, ...(ALIAS[province] ?? [])]) {
      NAMES.push({
        province,
        find: SHORT.has(n)
          ? new RegExp(`(?:จ\\.?\\s*|จังหวัด\\s*|เมือง\\s*|(?<![ก-๙]))${n}(?![ก-๙])`, "g")
          : new RegExp(n, "g"),
      });
    }
    for (const n of en) NAMES.push({ province, find: new RegExp(`(?<![a-z])${n}(?![a-z])`, "g") });
  }
}

/** Districts often written with no province after them. Only asked when nothing else says. */
const DISTRICT: [name: string, province: string][] = [
  ["บางละมุง", "ชลบุรี"],
  ["พัทยา", "ชลบุรี"],
  ["สัตหีบ", "ชลบุรี"],
  ["ศรีราชา", "ชลบุรี"],
  ["พนัสนิคม", "ชลบุรี"],
  ["หาดใหญ่", "สงขลา"],
  ["หัวหิน", "ประจวบคีรีขันธ์"],
];

/** สมุทรปราการ shares กรุงเทพฯ's prefix; these are its own postcodes. */
const SAMUT_PRAKAN = new Set(["10130", "10270", "10280", "10290", "10540", "10550", "10560", "10570"]);

/** Decomposed and doubled vowels look the same on screen and match nothing. */
const clean = (s: string) =>
  s.normalize("NFC").replace(/ํา/g, "ำ").replace(/เเ/g, "แ").toLowerCase();

/** The province a postcode belongs to; the last one, as an address ends with it. */
export function provinceOfPostcode(text: string): string | null {
  const codes = text.match(/(?<!\d)[1-9]\d{4}(?!\d)/g);
  const code = codes?.[codes.length - 1];
  if (!code) return null;
  return SAMUT_PRAKAN.has(code) ? "สมุทรปราการ" : (BY_POST.get(code.slice(0, 2)) ?? null);
}

/**
 * The province named in the text. The one named last: an address ends with its
 * province, and the ones before it are roads ("ถ.เชียงใหม่-ฮอด", "ถ.เพชรบุรี").
 */
export function provinceNamed(text: string): string | null {
  const t = clean(text);
  let best: { province: string; end: number } | null = null;
  for (const { province, find } of NAMES) {
    for (const m of t.matchAll(find)) {
      // A road's name is not where the road is.
      if (/(?:ถนน|ถ\.|ซอย|ซ\.)\s*$/.test(t.slice(0, m.index))) continue;
      const end = m.index + m[0].length;
      if (!best || end > best.end) best = { province, end };
    }
  }
  if (best) return best.province;
  // แขวง is a Bangkok word: no other province has them.
  return /แขวง/.test(t) ? "กรุงเทพมหานคร" : null;
}

/** The old system's own line, kept in the notes when a site was imported. */
const importedLine = (notes: string) => notes.split("ข้อความเดิมจากระบบเก่า:")[1] ?? "";

export function siteProvince(site: {
  name?: string | null;
  address?: string | null;
  notes?: string | null;
}): string | null {
  const address = site.address ?? "";
  return (
    provinceNamed(address) ??
    provinceOfPostcode(address) ??
    provinceNamed(importedLine(site.notes ?? "")) ??
    provinceNamed(site.name ?? "") ??
    DISTRICT.find(([d]) => address.includes(d))?.[1] ??
    null
  );
}

export const regionOf = (province: string | null | undefined): Region | null =>
  (province && REGION_OF.get(province)) || null;

export const regionLabel = (r: Region) => REGIONS.find((x) => x.value === r)!.label;

/** The codes are also in the check on technicians.zones (migration 0081). */
export const isRegion = (r: string): r is Region => REGIONS.some((x) => x.value === r);

export const provincesOf = (r: Region): string[] => TABLE[r].map(([province]) => province);
