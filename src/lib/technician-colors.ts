/**
 * The colours a technician can be given on the กองช่าง page: 100 of them,
 * all strong. No pastels, because a pale colour disappears behind a name.
 *
 * They were chosen in OKLCH: every one has a chroma of 0.13 or more and is no
 * lighter than its hue's most saturated point. From those candidates, 100 were
 * picked farthest-first, so no two look the same. They are listed in rows of
 * ten by hue (reds, oranges, yellows, greens, teals, blues, violets, purples,
 * magentas) and from dark to light within each row, which is how the picker
 * lays them out.
 *
 * Stored colours are checked against this list. Taking a colour out of it
 * would make the people who have it fail to save until they pick another, so
 * add colours rather than remove them.
 */
export const TECH_COLORS = [
  "#840744", "#880721", "#ac0c49", "#be0e2c", "#d51247", "#db1370", "#ef1550", "#f51678", "#fc1b1e", "#fc5176",
  "#822704", "#a10a0e", "#953b07", "#b23309", "#d22a0b", "#d2520e", "#de6f12", "#fb5512", "#fd7840", "#fd9753",
  "#a9590b", "#b7760f", "#b38c12", "#ce8212", "#aea215", "#cd9715", "#ea8a15", "#caac18", "#fcab1b", "#d3c01b",
  "#0e6506", "#436f08", "#68800c", "#71910f", "#959612", "#65a412", "#9fb417", "#70c518", "#9ed31b", "#2ee41c",
  "#0d7e40", "#16860b", "#11915b", "#1b970e", "#15a846", "#23b714", "#18b869", "#29d118", "#1dd278", "#20e26d",
  "#0c71b3", "#1394cd", "#15a572", "#17a6d9", "#1abf9e", "#45acfc", "#1ab9e2", "#20dea1", "#20dac8", "#40cffd",
  "#04458d", "#0444bd", "#075aa9", "#0239ec", "#0655e6", "#0c71de", "#1765fb", "#0f80ca", "#2881fb", "#1497f5",
  "#360cc5", "#500ab2", "#120fd9", "#6e0aaa", "#530fda", "#7211e2", "#4435f8", "#8426f5", "#7041fb", "#a042fb",
  "#73077d", "#8e0dad", "#8f11db", "#ad0fae", "#a511cf", "#c613c0", "#bb1fe1", "#d82ee1", "#c745fc", "#e550fc",
  "#7d0760", "#980960", "#930a84", "#ae0e8b", "#c3107c", "#d91396", "#e015bb", "#f817a5", "#f839d9", "#fd51b7",
] as const;

const SET = new Set<string>(TECH_COLORS);
export const isTechColor = (c: unknown): c is string => typeof c === "string" && SET.has(c);

const channels = (hex: string) =>
  [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
const linear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);

/** Text to write on top of a colour: white unless the colour is too light for it. */
export function textOn(hex: string): string {
  const [r, g, b] = channels(hex).map(linear);
  const y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return 1.05 / (y + 0.05) >= 3.6 ? "#ffffff" : "#111111";
}

/** OKLab, where straight-line distance is roughly how different two colours look. */
function oklab(hex: string): [number, number, number] {
  const [r, g, b] = channels(hex).map(linear);
  const l = Math.cbrt(0.4122214708 * r + 0.5363371077 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817104205 * g + 0.6299787487 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}
const LAB = new Map<string, [number, number, number]>(TECH_COLORS.map((c) => [c, oklab(c)]));
const distance = (a: string, b: string) => {
  const p = LAB.get(a) ?? oklab(a);
  const q = LAB.get(b) ?? oklab(b);
  return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
};

/**
 * A random colour that stands apart from the ones already `taken`.
 *
 * Picking uniformly would, across twenty people, usually hand two of them
 * look-alike colours. So the unused colours are ranked by how far each is from
 * the nearest taken one, and the pick is random among the best few. It is
 * still a surprise each time, but never a near-twin while better ones are left.
 */
export function randomTechColor(taken: Iterable<string | null | undefined>): string {
  const used = [...new Set([...taken].filter(isTechColor))];
  const free = TECH_COLORS.filter((c) => !used.includes(c));
  const pool = free.length ? free : [...TECH_COLORS];
  if (!used.length) return pool[Math.floor(Math.random() * pool.length)];
  const ranked = pool
    .map((c) => ({ c, d: Math.min(...used.map((u) => distance(c, u))) }))
    .sort((a, b) => b.d - a.d);
  const best = ranked.slice(0, Math.min(8, ranked.length));
  return best[Math.floor(Math.random() * best.length)].c;
}

/** Colours for `n` people at once, each kept apart from the others too. */
export function randomTechColors(n: number, taken: Iterable<string | null | undefined>): string[] {
  const all = [...taken].filter(isTechColor);
  const out: string[] = [];
  for (let i = 0; i < n; i++) {
    const c = randomTechColor([...all, ...out]);
    out.push(c);
  }
  return out;
}

/**
 * The colour to draw someone in: their own, or, while they have none yet, a
 * steady stand-in taken from their id. The stand-in only shows until the
 * กองช่าง page next opens and gives them a real one.
 */
export function techColor(t: { id: string; color?: string | null }): string {
  if (t.color && /^#[0-9a-f]{6}$/.test(t.color)) return t.color;
  let h = 0;
  for (let i = 0; i < t.id.length; i++) h = (h * 31 + t.id.charCodeAt(i)) >>> 0;
  return TECH_COLORS[h % TECH_COLORS.length];
}
