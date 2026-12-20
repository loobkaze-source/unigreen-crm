/** The code on a stamped photo: 12 characters, shown as XXXX-XXXX-XXXX. */

/** No I, L, O or U: they are misread as 1, 1, 0 and V off a small print. */
export const CODE_ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

/** What somebody typed or scanned, as it is stored; null when it can't be one. */
export function normalizeCode(input: string): string | null {
  const s = input
    .toUpperCase()
    .replace(/[\s-]/g, "")
    .replace(/[IL]/g, "1")
    .replace(/O/g, "0");
  return /^[0-9A-HJKMNP-TV-Z]{12}$/.test(s) ? s : null;
}

export const showCode = (code: string) => code.replace(/(.{4})(?=.)/g, "$1-");
