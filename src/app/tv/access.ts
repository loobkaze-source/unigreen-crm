import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { requireFullAccess } from "@/lib/page-access";
import { createAdminClient, isAdminKeyConfigured } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import type { SessionContext } from "@/lib/data";

/**
 * Who may see the wall screen: a signed-in office account, or a TV that was
 * given TV_PASSWORD once. The password opens /tv and nothing else; it is not
 * an account, and the pass it leaves behind is good only here.
 *
 * With TV_PASSWORD unset (or too short to be worth having) that door is shut
 * and /tv is for signed-in people only.
 */
const COOKIE = "tv_pass";
const DAYS = 180;
export const MIN_PASSWORD = 10;

function password(): string | null {
  const p = (process.env.TV_PASSWORD ?? "").trim();
  return p.length >= MIN_PASSWORD && isAdminKeyConfigured() ? p : null;
}

export const isTvPasswordSet = () => password() !== null;

const same = (a: string, b: string) =>
  // Hashed first: timingSafeEqual needs equal lengths, and a length is a hint.
  timingSafeEqual(createHash("sha256").update(a).digest(), createHash("sha256").update(b).digest());

/** Signed with the password itself in the key, so changing it signs every TV out. */
const sign = (expires: string, p: string) =>
  createHmac("sha256", `${process.env.SUPABASE_SERVICE_ROLE_KEY}:tv:${p}`).update(expires).digest("hex");

/** Checks what was typed and, when it is right, leaves the pass on this device. */
export async function openWithPassword(typed: string): Promise<boolean> {
  const p = password();
  if (!p || !same(typed.trim(), p)) return false;
  const expires = String(Date.now() + DAYS * 86_400_000);
  (await cookies()).set(COOKIE, `${expires}.${sign(expires, p)}`, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/tv",
    maxAge: DAYS * 86_400,
  });
  return true;
}

async function hasPass(): Promise<boolean> {
  const p = password();
  const [expires, mark, ...rest] = ((await cookies()).get(COOKIE)?.value ?? "").split(".");
  if (!p || !expires || !mark || rest.length) return false;
  return same(mark, sign(expires, p)) && Number(expires) > Date.now();
}

export type TvAccess = { supabase: SessionContext["supabase"]; orgId: string };

/** The database to read from, or null when the password is still to be given. */
export async function tvAccess(): Promise<TvAccess | null> {
  if (await hasPass()) {
    // No account behind it, so no row-level security to lean on: loadTv names
    // the org in every query, and only what it draws leaves the server.
    const supabase = createAdminClient() as unknown as SessionContext["supabase"];
    const { data, error } = await supabase.from("organizations").select("id").limit(2);
    if (error) throw new Error(error.message);
    // With two it would be a guess whose work to put on the wall.
    if (data?.length !== 1) throw new Error("จอ TV แบบใช้รหัสผ่านรองรับ workspace เดียว");
    return { supabase, orgId: data[0].id as string };
  }
  const { data } = await (await createClient()).auth.getClaims();
  if (!data?.claims?.sub) return null;
  const { supabase, org, mustChangePassword } = await requireFullAccess();
  // The (app) layout holds everyone else to this; /tv is not inside it.
  if (mustChangePassword) redirect("/set-password");
  return { supabase, orgId: org.id };
}
