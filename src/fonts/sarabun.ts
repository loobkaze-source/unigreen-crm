import localFont from "next/font/local";
import "./families.css";

/** The printed documents' font. See noto-sans-thai.ts for why it is split. */
const sarabunThai = localFont({
  src: [
    { path: "./sarabun-400-thai.woff2", weight: "400", style: "normal" },
    { path: "./sarabun-600-thai.woff2", weight: "600", style: "normal" },
    { path: "./sarabun-700-thai.woff2", weight: "700", style: "normal" },
  ],
  variable: "--sarabun-thai",
  display: "swap",
  adjustFontFallback: false,
  declarations: [
    {
      prop: "unicode-range",
      value:
        "U+02D7, U+0303, U+0331, U+0E01-0E5B, U+200C-200D, U+25CC",
    },
  ],
});

const sarabunLatin = localFont({
  src: [
    { path: "./sarabun-400-latin.woff2", weight: "400", style: "normal" },
    { path: "./sarabun-600-latin.woff2", weight: "600", style: "normal" },
    { path: "./sarabun-700-latin.woff2", weight: "700", style: "normal" },
  ],
  variable: "--sarabun-latin",
  display: "swap",
  declarations: [
    {
      prop: "unicode-range",
      value:
        "U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD",
    },
  ],
});

const sarabunLatinExt = localFont({
  src: [
    { path: "./sarabun-400-latin-ext.woff2", weight: "400", style: "normal" },
    { path: "./sarabun-600-latin-ext.woff2", weight: "600", style: "normal" },
    { path: "./sarabun-700-latin-ext.woff2", weight: "700", style: "normal" },
  ],
  variable: "--sarabun-latin-ext",
  display: "swap",
  preload: false,
  adjustFontFallback: false,
  declarations: [
    {
      prop: "unicode-range",
      value:
        "U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+0304, U+0308, U+0329, U+1D00-1DBF, U+1E00-1E9F, U+1EF2-1EFF, U+2020, U+20A0-20AB, U+20AD-20C4, U+2113, U+2C60-2C7F, U+A720-A7FF",
    },
  ],
});

export const sarabunClass = `${sarabunThai.variable} ${sarabunLatin.variable} ${sarabunLatinExt.variable} font-family-sarabun`;
