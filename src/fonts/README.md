# Fonts

Kept here, not fetched by `next/font/google`, so a build never depends on
reaching Google. Each `.css` file holds the `@font-face` rules and the class
(or variable) the app uses; import it where the font is needed.

The `.woff2` files are the ones Google Fonts serves, split by script as Google
splits them, unmodified. The `unicode-range` in the CSS belongs to that split:
change a file and its range together. The "... Fallback" faces are Arial
resized to match, so text does not jump when the real font arrives.

To add a weight, take the file and its rule from
`https://fonts.googleapis.com/css2?family=...`.

| Font | Used for | Copyright |
| --- | --- | --- |
| Noto Sans Thai (400-700, one variable file) | the whole app | 2022 The Noto Project Authors (https://github.com/notofonts/thai) |
| Sarabun (400, 600, 700) | printed reports and quotations | 2018 The Sarabun Project Authors (https://github.com/cadsondemak/Sarabun) |
| Mali (700) | bear and nimo skins | 2018 The Mali Project Authors (https://github.com/cadsondemak/Mali) |
| Chakra Petch (700) | mecha skin | 2018 The Chakra Petch Project Authors (https://github.com/m4rc1e/Chakra-Petch.git) |
| Chonburi (400) | pirate skin | (c) 2015, Cadson Demak (info@cadsondemak.com) |

All are licensed under the SIL Open Font License 1.1: https://openfontlicense.org
