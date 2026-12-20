"use server";

import { randomBytes } from "node:crypto";
import { type ActionResult, fail, ok } from "@/lib/action-result";
import { getSessionContext } from "@/lib/data";
import { fmtDateTimeSec } from "@/lib/format";
import { CODE_ALPHABET } from "@/lib/photo-code";
import { validPicture, type PictureCells } from "@/lib/photo-seal";
import type { StampInfo } from "@/lib/photo-stamp";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Where a stamp's QR points. Always the live site, whatever address the app was
 * opened at: the code is burned into the photo, and one that points at a
 * preview or a laptop is dead for good.
 */
const VERIFY_BASE = (process.env.APP_URL || "https://unicloudcrm.netlify.app").replace(/\/$/, "");

/**
 * The shutter was pressed: records when, who, and where the phone says it is,
 * and hands back what to print on the photo. The photo itself is never sent
 * here, only the fingerprint of what the lens saw.
 *
 * Written with the service-role key because nobody signed in may write
 * photo_stamps (migration 0074). The time is the database's. The place is the
 * phone's word, so only its shape is checked.
 */
export async function issuePhotoStamp(
  at: { lat: number; lng: number; accuracyM: number } | null,
  deviceAt: string,
  picture: PictureCells
): Promise<{ ok: true; stamp: StampInfo } | { ok: false; error: string }> {
  const ctx = await getSessionContext();
  if (
    at &&
    !(Math.abs(at.lat) <= 90 && Math.abs(at.lng) <= 180 && at.accuracyM >= 0 && at.accuracyM < 1e7)
  ) {
    return { ok: false, error: "พิกัดจากมือถือไม่ถูกต้อง" };
  }
  if (!validPicture(picture)) return { ok: false, error: "อ่านภาพจากกล้องไม่ได้" };

  const { data: tech } = await ctx.supabase
    .from("technicians")
    .select("name")
    .eq("org_id", ctx.org.id)
    .eq("user_id", ctx.userId)
    .maybeSingle();

  const device = new Date(deviceAt);
  const code = Array.from(randomBytes(12), (b) => CODE_ALPHABET[b & 31]).join("");

  const { data, error } = await createAdminClient()
    .from("photo_stamps")
    .insert({
      org_id: ctx.org.id,
      code,
      taken_by: ctx.userId,
      taken_by_name: tech?.name || ctx.profile?.full_name || ctx.email || "ไม่ทราบชื่อ",
      device_at: Number.isNaN(device.getTime()) ? null : device.toISOString(),
      lat: at?.lat ?? null,
      lng: at?.lng ?? null,
      accuracy_m: at?.accuracyM ?? null,
      photo_w: picture.w,
      photo_h: picture.h,
      cells: picture.cells,
    })
    .select("taken_at, taken_by_name")
    .single();
  if (error) return { ok: false, error: error.message };

  return {
    ok: true,
    stamp: {
      code,
      url: `${VERIFY_BASE}/v/${code}`,
      takenAt: fmtDateTimeSec(data.taken_at),
      takenBy: data.taken_by_name,
      lat: at?.lat ?? null,
      lng: at?.lng ?? null,
      accuracyM: at?.accuracyM ?? null,
    },
  };
}

/** The hash of a stamped file belongs to the seconds after its shutter. */
const SEAL_WINDOW_MS = 2 * 60_000;

/**
 * The fingerprint of the finished photo, with its stamp on: the hash of the
 * file, and its squares in place of the bare picture's. Set once, by whoever
 * took the photo, right after taking it — never replaced, or an edited file
 * could be passed off as the original.
 */
export async function sealPhotoStamp(
  code: string,
  sha256: string,
  picture: PictureCells
): Promise<ActionResult> {
  const ctx = await getSessionContext();
  if (!/^[0-9a-f]{64}$/.test(sha256)) return fail("ลายนิ้วมือไฟล์ไม่ถูกต้อง");
  if (!validPicture(picture)) return fail("อ่านภาพจากกล้องไม่ได้");
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("photo_stamps")
    .update({ sha256, cells: picture.cells })
    .eq("code", code)
    .eq("org_id", ctx.org.id)
    .eq("taken_by", ctx.userId)
    .eq("photo_w", picture.w)
    .eq("photo_h", picture.h)
    .is("sha256", null)
    .gt("taken_at", new Date(Date.now() - SEAL_WINDOW_MS).toISOString())
    .select("id");
  if (error) return fail(error.message);
  if (data?.length) return ok();
  // Asked again because the first answer got lost on the way back.
  const { data: done } = await admin
    .from("photo_stamps")
    .select("id")
    .eq("code", code)
    .eq("org_id", ctx.org.id)
    .eq("taken_by", ctx.userId)
    .eq("sha256", sha256)
    .maybeSingle();
  return done ? ok() : fail("บันทึกลายนิ้วมือไฟล์ไม่ได้");
}
