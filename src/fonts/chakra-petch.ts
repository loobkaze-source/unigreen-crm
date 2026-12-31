import localFont from "next/font/local";
import "./families.css";

/**
 * A skin's display font. Not preloaded: the file is fetched when something is
 * drawn in it, which is only ever under that skin.
 */
const chakraPetchThai = localFont({
  src: [
    { path: "./chakra-petch-700-thai.woff2", weight: "700", style: "normal" },
  ],
  variable: "--chakra-petch-thai",
  display: "swap",
  preload: false,
  adjustFontFallback: false,
  declarations: [
    {
      prop: "unicode-range",
      value:
        "U+02D7, U+0303, U+0331, U+0E01-0E5B, U+200C-200D, U+25CC",
    },
  ],
});

const chakraPetchLatin = localFont({
  src: [
    { path: "./chakra-petch-700-latin.woff2", weight: "700", style: "normal" },
  ],
  variable: "--chakra-petch-latin",
  display: "swap",
  preload: false,
  declarations: [
    {
      prop: "unicode-range",
      value:
        "U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD",
    },
  ],
});

export const chakraPetchVars = `${chakraPetchThai.variable} ${chakraPetchLatin.variable}`;
export const chakraPetchClass = `${chakraPetchVars} font-family-chakra-petch`;
