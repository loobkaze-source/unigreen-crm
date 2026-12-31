import localFont from "next/font/local";

/**
 * The app's screen font. Every font here is a file in this folder and not
 * next/font/google, which fetches from Google at each build: a build failed
 * whenever that fetch did.
 *
 * One call per script, as Google splits them, so a browser fetches only what a
 * page uses. globals.css puts the three together as --font-sans. Only the last
 * in that list keeps the Arial stand-in, or it would answer for the others. The
 * constants are named apart in every file: the name becomes the font family's.
 */
const notoSansThaiThai = localFont({
  src: [{ path: "./noto-sans-thai-thai.woff2", weight: "400 700", style: "normal" }],
  variable: "--noto-sans-thai-thai",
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

const notoSansThaiLatin = localFont({
  src: [{ path: "./noto-sans-thai-latin.woff2", weight: "400 700", style: "normal" }],
  variable: "--noto-sans-thai-latin",
  display: "swap",
  declarations: [
    {
      prop: "unicode-range",
      value:
        "U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD",
    },
  ],
});

const notoSansThaiLatinExt = localFont({
  src: [{ path: "./noto-sans-thai-latin-ext.woff2", weight: "400 700", style: "normal" }],
  variable: "--noto-sans-thai-latin-ext",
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

/** Puts the --noto-sans-thai-* variables on <html>. */
export const notoSansThaiVars = `${notoSansThaiThai.variable} ${notoSansThaiLatin.variable} ${notoSansThaiLatinExt.variable}`;
