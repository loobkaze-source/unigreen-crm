/**
 * The app's own stickers: KOBU, drawn by scripts/build-kobu-stickers.mjs into
 * public/stickers. A message keeps only the slug ("kobu/07", migration 0095),
 * so a number that has been sent must go on meaning the same picture.
 */
export const STICKERS = [
  ["kobu/01", "สวัสดีครับ"],
  ["kobu/02", "รับทราบ!"],
  ["kobu/03", "ขอบคุณครับ"],
  ["kobu/04", "โอเค!"],
  ["kobu/05", "กำลังไปครับ"],
  ["kobu/06", "ถึงไซต์แล้ว"],
  ["kobu/07", "ขอคิดแป๊บ"],
  ["kobu/08", "งานเสร็จแล้ว!"],
  ["kobu/09", "สู้ ๆ นะ!"],
  ["kobu/10", "ขอโทษครับ"],
  ["kobu/11", "ง่วงแล้ว…"],
  ["kobu/12", "เยี่ยมมาก!"],
  ["kobu/13", "รอสักครู่นะ"],
  ["kobu/14", "ด่วนมาก!"],
  ["kobu/15", "กินข้าวกัน"],
  ["kobu/16", "ฝันดีครับ"],
  ["kobu/17", "ฮ่า ๆ ๆ"],
  ["kobu/18", "ห๊ะ!?"],
  ["kobu/19", "รักเลย"],
  ["kobu/20", "ฮือ ๆ ๆ"],
] as const;

const WORDS = new Map<string, string>(STICKERS);

export const stickerWords = (slug: string) => WORDS.get(slug) ?? "สติกเกอร์";
export const stickerUrl = (slug: string) => `/stickers/${slug}.webp`;
/** Small and still, for choosing from. */
export const stickerThumb = (slug: string) => `/stickers/${slug}-s.webp`;
