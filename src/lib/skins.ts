/**
 * Personal skins: a look that belongs to the logins listed here and to nobody else.
 *
 * Decided on the server from the verified session (see the (app) layout), so
 * another account never receives the attribute the skin's CSS hangs on. Keys
 * are the full login email, lower case, matched exactly; a username-only login
 * is username@unicloud.local (src/lib/username.ts).
 */
export type Skin = "pirate" | "nimo" | "bear" | "mecha";

const SKIN_BY_EMAIL: ReadonlyMap<string, Skin> = new Map([
  ["vasawat@uniwave.co.th", "mecha"],
  ["prakaidao@unicloud.local", "nimo"],
  ["lookmoo@unicloud.local", "bear"],
]);

export function skinFor(email: string | null | undefined): Skin | null {
  return SKIN_BY_EMAIL.get(email?.trim().toLowerCase() ?? "") ?? null;
}
