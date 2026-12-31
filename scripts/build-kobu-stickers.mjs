// Draws KOBU's chat stickers -> public/stickers/kobu/NN.webp (moving) and
// NN-s.webp (still, for the picker). Run when a sticker is added or changed:
//
//   node scripts/build-kobu-stickers.mjs <path to playwright-core> [NN …]
//
// It opens Chrome (playwright-core is not a dependency of the app; install it
// anywhere), poses the same 3D model the app uses, and writes the frames with
// sharp. The list of stickers for the picker is src/lib/stickers.ts.
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import ts from "typescript";
import sharp from "sharp";

const [playwright, ...only] = process.argv.slice(2);
const { chromium } = createRequire(pathToFileURL(`${playwright}/package.json`))("playwright-core");
const SIZE = 280;
const FRAMES = 20;
const OUT = "public/stickers/kobu";

const engine = ts.transpileModule(readFileSync("src/components/kobu/kobu-engine.ts", "utf8"), {
  compilerOptions: { target: "ES2022", module: "ES2022" },
}).outputText;
const font = (f) => `data:font/woff2;base64,${readFileSync(`src/fonts/${f}`).toString("base64")}`;

/** Runs in the page. `q` goes 0..1 and round again, so every movement must too. */
function setUp() {
  const TAU = Math.PI * 2;
  const s = (q, n = 1, at = 0) => Math.sin((q * n + at) * TAU);
  const up = (q, n = 1) => Math.abs(Math.sin(q * n * Math.PI));
  const joy = { happy: 1, mouth: 0.8 };
  const heart = (c, x, y, r, a = 1) => {
    c.save(); c.globalAlpha = a; c.translate(x, y); c.scale(r, r); c.beginPath(); c.moveTo(0, 0.35);
    c.bezierCurveTo(-1.1, -0.4, -0.55, -1.05, 0, -0.5); c.bezierCurveTo(0.55, -1.05, 1.1, -0.4, 0, 0.35);
    c.fillStyle = "#f43f5e"; c.fill(); c.restore();
  };
  const star = (c, x, y, r, turn = 0, colour = "#fbbf24") => {
    c.save(); c.translate(x, y); c.rotate(turn); c.beginPath();
    for (let i = 0; i < 10; i++) { const a = (i * Math.PI) / 5 - Math.PI / 2, k = i % 2 ? r * 0.45 : r; c.lineTo(Math.cos(a) * k, Math.sin(a) * k); }
    c.closePath(); c.fillStyle = colour; c.fill(); c.lineWidth = 2; c.strokeStyle = "#fff"; c.stroke(); c.restore();
  };
  const word = (c, text, x, y, px, colour, a = 1, turn = 0) => {
    c.save(); c.globalAlpha = a; c.translate(x, y); c.rotate(turn); c.font = `800 ${px}px Noto`; c.textAlign = "center";
    c.lineJoin = "round"; c.lineWidth = px * 0.3; c.strokeStyle = "#fff"; c.strokeText(text, 0, 0); c.fillStyle = colour; c.fillText(text, 0, 0); c.restore();
  };
  const drop = (c, x, y, r) => {
    c.beginPath(); c.moveTo(x, y - r * 1.6); c.quadraticCurveTo(x + r * 1.2, y, x, y + r * 0.8); c.quadraticCurveTo(x - r * 1.2, y, x, y - r * 1.6);
    c.fillStyle = "#38bdf8"; c.fill();
  };
  const bits = (c, q) => {
    const col = ["#f43f5e", "#fbbf24", "#22c55e", "#3b82f6", "#a855f7"];
    for (let i = 0; i < 22; i++) {
      const y = ((q + ((i * 0.37) % 1)) % 1) * 250 - 10;
      c.save(); c.translate(12 + ((i * 61) % 256), y); c.rotate(q * TAU + i); c.fillStyle = col[i % 5]; c.fillRect(-4, -2.5, 8, 5); c.restore();
    }
  };
  const BLUE = "#1d4ed8", GREEN = "#15803d", RED = "#dc2626", PINK = "#be185d", INK = "#1e293b", ORANGE = "#c2410c", VIOLET = "#6d28d9";
  // text, colour, pose(q), and what is drawn behind and in front of him.
  window.STICKERS = {
    "01": ["สวัสดีครับ", BLUE, (q) => ({ ...joy, wave: 1, swing: s(q, 3), lean: 0.3 - 0.1 * s(q, 3) })],
    "02": ["รับทราบ!", GREEN, (q) => ({ ...joy, headNod: 0.16 * up(q, 2), hop: 3 * up(q, 2) }), null, (c, q) => { c.save(); c.translate(228, 70); c.scale(1 + 0.12 * s(q, 2), 1 + 0.12 * s(q, 2)); c.beginPath(); c.arc(0, 0, 24, 0, TAU); c.fillStyle = "#22c55e"; c.fill(); c.lineWidth = 6; c.strokeStyle = "#fff"; c.lineCap = c.lineJoin = "round"; c.beginPath(); c.moveTo(-10, 1); c.lineTo(-3, 9); c.lineTo(11, -8); c.stroke(); c.restore(); }],
    "03": ["ขอบคุณครับ", PINK, (q) => ({ happy: 1, headNod: 0.42 * up(q), squash: 0.03 * up(q) }), null, (c, q) => { for (const [x, y, d] of [[44, 90, 0], [236, 76, 0.4], [226, 140, 0.7]]) heart(c, x, y - 8 * s(q, 1, d), 15 + 3 * s(q, 2, d)); }],
    "04": ["โอเค!", GREEN, (q) => ({ ...joy, hop: 9 * up(q, 2), squash: 0.05 * (1 - up(q, 2)), wave: 0.75 })],
    "05": ["กำลังไปครับ", BLUE, (q) => ({ step: s(q, 2), lean: 0.3 * s(q, 2), elbow: 0.5 + 0.4 * s(q, 2), turn: 0.5, hop: 2 * up(q, 4) }), (c, q) => { c.lineCap = "round"; c.lineWidth = 5; c.strokeStyle = "#93c5fd"; for (let i = 0; i < 3; i++) { const x = 14 + ((q * 2 + i / 3) % 1) * 34; c.beginPath(); c.moveTo(x, 90 + i * 34); c.lineTo(x + 26, 90 + i * 34); c.stroke(); } }],
    "06": ["ถึงไซต์แล้ว", ORANGE, (q) => ({ ...joy, wave: 1, swing: 0.6 * s(q, 2) }), null, (c, q) => { const y = 66 - 10 * up(q, 2); c.beginPath(); c.arc(46, y, 21, Math.PI * 0.85, Math.PI * 0.15); c.lineTo(46, y + 44); c.closePath(); c.fillStyle = "#ef4444"; c.fill(); c.lineWidth = 4; c.strokeStyle = "#fff"; c.stroke(); c.beginPath(); c.arc(46, y, 8, 0, TAU); c.fillStyle = "#fff"; c.fill(); }],
    "07": ["ขอคิดแป๊บ", VIOLET, (q) => ({ lean: 0.38 + 0.08 * s(q), headTurn: 0.3, headNod: -0.16, elbow: 0.8 }), null, (c, q) => { for (let i = 0; i < 3; i++) word(c, "?", 206 + i * 24, 84 - i * 18 - 6 * s(q, 1, i / 3), 30 + i * 7, VIOLET, 1, 0.2); }],
    "08": ["งานเสร็จแล้ว!", GREEN, (q) => ({ ...joy, step: 0.75 * s(q, 2), lean: 0.4 * s(q, 2), elbow: 0.6 + 0.4 * s(q, 2), hop: 4 * up(q, 4) }), bits],
    "09": ["สู้ ๆ นะ!", RED, (q) => ({ ...joy, wave: 0.7 + 0.3 * up(q, 3), hop: 6 * up(q, 3), squash: -0.03 * up(q, 3) }), (c, q) => { c.save(); c.translate(140, 110); for (let i = 0; i < 12; i++) { c.rotate(TAU / 12); const k = 98 + 10 * s(q, 3); c.beginPath(); c.moveTo(k, -4); c.lineTo(k + 30, 0); c.lineTo(k, 4); c.fillStyle = i % 2 ? "#fb923c" : "#facc15"; c.fill(); } c.restore(); }],
    "10": ["ขอโทษครับ", INK, (q) => ({ headNod: 0.32 + 0.1 * up(q), blink: 0.9, squash: 0.05 }), null, (c, q) => drop(c, 208, 62 + 8 * s(q), 11)],
    "11": ["ง่วงแล้ว…", VIOLET, (q) => ({ blink: 1, lean: 0.3 + 0.06 * s(q), headNod: 0.2 + 0.05 * s(q), squash: 0.015 * s(q) }), null, (c, q) => { for (let i = 0; i < 3; i++) { const k = (q + i / 3) % 1; word(c, "z", 200 + k * 44, 100 - k * 74, 20 + k * 22, VIOLET, Math.sin(k * Math.PI)); } }],
    "12": ["เยี่ยมมาก!", ORANGE, (q) => ({ ...joy, wave: 0.8, hop: 5 * up(q, 2), lean: 0.15 * s(q) }), null, (c, q) => { for (const [x, y, r, d] of [[40, 70, 19, 0], [240, 60, 22, 0.3], [34, 150, 13, 0.6], [246, 146, 14, 0.8]]) star(c, x, y, r * (1 + 0.2 * s(q, 2, d)), 0.3 * s(q, 1, d)); }],
    "13": ["รอสักครู่นะ", BLUE, (q) => ({ headTurn: 0.45 * s(q), lean: 0.1 * s(q), step: 0.2 * s(q, 2) }), null, (c, q) => { c.save(); c.translate(230, 76); c.beginPath(); c.arc(0, 0, 27, 0, TAU); c.fillStyle = "#fff"; c.fill(); c.lineWidth = 6; c.strokeStyle = BLUE; c.stroke(); c.lineCap = "round"; c.lineWidth = 4; c.strokeStyle = INK; for (const [n, l] of [[1, 17], [0, 11]]) { const a = q * TAU * n - Math.PI / 2; c.beginPath(); c.moveTo(0, 0); c.lineTo(Math.cos(a) * l, Math.sin(a) * l); c.stroke(); } c.restore(); }],
    "14": ["ด่วนมาก!", RED, (q) => ({ mouth: 1, lean: 0.18 * s(q, 5), step: 0.8 * s(q, 4), hop: 3 * up(q, 8), elbow: 0.8 }), null, (c, q) => { word(c, "!!", 236, 92, 60 + 8 * s(q, 4), RED, 1, 0.15); drop(c, 52, 70 + 6 * s(q, 4), 10); }],
    "15": ["กินข้าวกัน", ORANGE, (q) => ({ ...joy, mouth: 0.3 + 0.7 * up(q, 3), elbow: 0.7, lean: 0.12 * s(q) }), null, (c, q) => { c.beginPath(); c.arc(228, 158, 31, 0, Math.PI); c.closePath(); c.fillStyle = "#ef4444"; c.fill(); c.lineWidth = 3; c.strokeStyle = "#fff"; c.stroke(); c.beginPath(); c.ellipse(228, 157, 27, 15, 0, Math.PI, TAU); c.fillStyle = "#fff7ed"; c.fill(); c.lineCap = "round"; c.lineWidth = 4; c.strokeStyle = "#cbd5e1"; for (let i = 0; i < 3; i++) { const x = 214 + i * 14; c.beginPath(); for (let k = 0; k <= 10; k++) c.lineTo(x + 4 * s(q, 1, k / 10), 134 - k * 3); c.stroke(); } }],
    "16": ["ฝันดีครับ", VIOLET, (q) => ({ blink: 1, happy: 0.6, lean: 0.14 * s(q) }), null, (c, q) => { c.save(); c.translate(226, 70); c.rotate(-0.3 + 0.06 * s(q)); c.beginPath(); c.arc(0, 0, 27, 0.6, TAU - 0.6); c.arc(14, 0, 19, TAU - 0.95, 0.95, true); c.closePath(); c.fillStyle = "#fbbf24"; c.fill(); c.restore(); star(c, 48, 70, 11 + 3 * s(q, 2)); star(c, 36, 128, 8 + 2 * s(q, 2, 0.5)); }],
    "17": ["ฮ่า ๆ ๆ", ORANGE, (q) => ({ happy: 1, mouth: 0.6 + 0.4 * up(q, 5), headNod: -0.16 + 0.07 * s(q, 5), squash: 0.025 * s(q, 5), hop: 1.5 * up(q, 5) }), null, (c, q) => { word(c, "ฮ่า", 46, 82 - 5 * s(q, 2), 28, ORANGE, 1, -0.25); word(c, "ฮ่า", 238, 74 - 5 * s(q, 2, 0.5), 28, ORANGE, 1, 0.25); }],
    "18": ["ห๊ะ!?", RED, (q) => ({ mouth: 1, headNod: -0.18, squash: -0.04 - 0.01 * s(q, 6), lean: 0.05 * s(q, 6), wave: 0.4 }), (c, q) => { c.lineCap = "round"; c.lineWidth = 7; c.strokeStyle = "#facc15"; for (let i = 0; i < 9; i++) { const a = Math.PI * (1.02 + i * 0.12), k = 108 + 7 * s(q, 3); c.beginPath(); c.moveTo(140 + Math.cos(a) * k, 122 + Math.sin(a) * k); c.lineTo(140 + Math.cos(a) * (k + 20), 122 + Math.sin(a) * (k + 20)); c.stroke(); } }],
    "19": ["รักเลย", PINK, (q) => ({ ...joy, lean: 0.3 * s(q), headTurn: 0.15 * s(q) }), null, (c, q) => { for (let i = 0; i < 6; i++) { const k = (q + i / 6) % 1; heart(c, 30 + ((i * 97) % 226), 205 - k * 190, 13 + (i % 3) * 4, Math.sin(k * Math.PI)); } }],
    "20": ["ฮือ ๆ ๆ", BLUE, (q) => ({ blink: 1, mouth: 0.7 + 0.2 * s(q, 4), headNod: 0.1, lean: 0.06 * s(q, 4), squash: 0.03 }), null, (c, q) => { for (let i = 0; i < 4; i++) { const k = (q * 2 + i / 4) % 1; for (const d of [-1, 1]) { c.globalAlpha = 1 - k * 0.6; drop(c, 140 + d * (40 + k * 46), 124 + k * k * 66 - 18 * Math.sin(k * Math.PI), 8); } } c.globalAlpha = 1; }],
  };
  window.word = word;
}

const browser = await chromium.launch({ channel: "chrome", headless: true, args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
const page = await browser.newPage();
await page.setContent(`<style>
  @font-face{font-family:Noto;font-weight:100 900;src:url(${font("noto-sans-thai-thai.woff2")});unicode-range:U+0E00-0E7F}
  @font-face{font-family:Noto;font-weight:100 900;src:url(${font("noto-sans-thai-latin.woff2")});unicode-range:U+0000-00FF,U+2026}
  canvas{width:${SIZE}px;height:${SIZE}px}</style><canvas id="k"></canvas>`);
await page.evaluate(setUp);
await page.evaluate(
  async ({ engine, model, size }) => {
    await Promise.all(["ก", "a"].map((x) => document.fonts.load("800 40px Noto", x)));
    const mod = await import(URL.createObjectURL(new Blob([engine], { type: "text/javascript" })));
    const canvas = document.getElementById("k");
    const kobu = new mod.KobuEngine(canvas, JSON.parse(model));
    const flat = Object.assign(document.createElement("canvas"), { width: size, height: size });
    const c = flat.getContext("2d", { willReadFrequently: true });
    window.frame = (id, q) => {
      const [text, colour, pose, behind, front] = window.STICKERS[id];
      kobu.draw({ ...mod.REST, breeze: 0, ...pose(q) }, 1 / 12);
      c.clearRect(0, 0, size, size);
      behind?.(c, q);
      const h = 236, w = (h * canvas.width) / canvas.height;
      c.drawImage(canvas, (size - w) / 2, 2, w, h);
      front?.(c, q);
      window.word(c, text, size / 2, size - 20, text.length > 10 ? 38 : 44, colour);
      let raw = "";
      const d = c.getImageData(0, 0, size, size).data;
      for (let i = 0; i < d.length; i += 8192) raw += String.fromCharCode(...d.subarray(i, i + 8192));
      return btoa(raw);
    };
  },
  { engine, model: readFileSync("public/kobu/kobu.json", "utf8"), size: SIZE }
);

let total = 0;
for (const id of await page.evaluate(() => Object.keys(window.STICKERS).sort())) {
  if (only.length && !only.includes(id)) continue;
  // Once round unseen first, so the leaves are already swinging in step.
  const frames = await page.evaluate(({ id, n }) => {
    for (let i = 0; i < n; i += 2) window.frame(id, i / n);
    return Array.from({ length: n }, (_, i) => window.frame(id, i / n));
  }, { id, n: FRAMES });
  const raw = Buffer.concat(frames.map((f) => Buffer.from(f, "base64")));
  const moving = await sharp(raw, { raw: { width: SIZE, height: SIZE * FRAMES, channels: 4, pageHeight: SIZE } })
    .webp({ quality: 70, alphaQuality: 70, effort: 4, loop: 0, delay: Array(FRAMES).fill(80) })
    .toBuffer();
  const still = await sharp(raw.subarray(SIZE * SIZE * 4 * 3, SIZE * SIZE * 4 * 4), { raw: { width: SIZE, height: SIZE, channels: 4 } })
    .resize(160).webp({ quality: 80 }).toBuffer();
  writeFileSync(`${OUT}/${id}.webp`, moving);
  writeFileSync(`${OUT}/${id}-s.webp`, still);
  total += moving.length;
  console.log(`${id}: ${(moving.length / 1024) | 0} KB, still ${(still.length / 1024) | 0} KB`);
}
console.log(`${(total / 1e6).toFixed(1)} MB in all`);
await browser.close();
