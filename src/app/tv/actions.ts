"use server";

import { openWithPassword } from "./access";

export type TvLoginState = { error?: string };

/** The page is drawn again once the pass is set, and this time it opens. */
export async function enterTv(_: TvLoginState, form: FormData): Promise<TvLoginState> {
  if (await openWithPassword(String(form.get("password") ?? "").slice(0, 200))) return {};
  // Slows down anyone trying one after another.
  await new Promise((r) => setTimeout(r, 1500));
  return { error: "รหัสผ่านไม่ถูกต้อง" };
}
