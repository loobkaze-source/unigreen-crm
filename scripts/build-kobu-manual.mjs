// Turns docs/manual-th.html into the text KOBU answers from (src/lib/kobu/manual.ts).
// Runs before every build, so editing the manual is all it takes to teach him.
import { readFileSync, writeFileSync } from "node:fs";

const html = readFileSync("docs/manual-th.html", "utf8");
const main = html.slice(html.indexOf("<main>"), html.indexOf("</main>"));
const text = main
  // The drawn screens hold made-up customers and numbers; their captions stay.
  .replace(/<div class="shot-frame">[\s\S]*?(?=<figcaption)/g, "")
  .replace(/<(svg|script|style|button)\b[\s\S]*?<\/\1>/g, "")
  .replace(/<i class="pin">(\d+)<\/i>/g, "($1) ")
  .replace(/\s*\n\s*/g, " ")
  .replace(/<h([1-4])[^>]*>/g, (_, n) => `\n\n${"#".repeat(Number(n))} `)
  .replace(/<li[^>]*>/g, "\n- ")
  .replace(/<\/t[hd]>\s*<t[hd][^>]*>/g, " | ")
  .replace(/<(p|tr|figcaption|ul|ol|table|section|figure)\b[^>]*>/g, "\n")
  .replace(/<\/?(strong|b)\b[^>]*>/g, "**")
  .replace(/<br\s*\/?>/g, " ")
  .replace(/<[^>]+>/g, "")
  .replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&amp;/g, "&")
  .split("\n").map((l) => l.replace(/\s+/g, " ").trim()).join("\n")
  .replace(/\n{3,}/g, "\n\n")
  .trim();

if (text.length < 5000) throw new Error("The manual came out almost empty — has its markup changed?");
writeFileSync(
  "src/lib/kobu/manual.ts",
  `// Generated from docs/manual-th.html by scripts/build-kobu-manual.mjs — do not edit.\nexport const MANUAL = ${JSON.stringify(text)};\n`
);
console.log(`KOBU's manual: ${text.length} characters`);
