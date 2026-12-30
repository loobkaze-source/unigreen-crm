// Turns KOBU's viewer page into the data file the app loads.
//   node scripts/build-kobu-model.mjs <path to kobu_viewer.html>
// Only needed again when the model itself changes (KOBU.zip -> code/build.py).
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";

const src = process.argv[2];
if (!src) throw new Error("usage: node scripts/build-kobu-model.mjs <kobu_viewer.html>");
const html = readFileSync(src, "utf8");
const from = html.indexOf("const D=") + "const D=".length;
const D = JSON.parse(html.slice(from, html.indexOf(", $=i=>", from)));

// The wire frame and its zones are for the viewer's "show mesh" only.
const parts = D.parts.map(({ n, h, j, jw, p, f, c, e, m, k }) => ({ n, h, j, jw, p, f, c, e, m, k }));
const { s, piv, lean, bones, leaves, top, tilt, poses, moves } = D;
delete poses.LeafBend;
delete moves.LeafBend;
mkdirSync("public/kobu", { recursive: true });
writeFileSync(
  "public/kobu/kobu.json",
  JSON.stringify({ s, piv, lean, bones, leaves, top, tilt, poses, moves, parts })
);
