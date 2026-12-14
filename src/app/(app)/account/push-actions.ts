"use server";

import { getSessionContext } from "@/lib/data";
import { type ActionResult, ok, fail } from "@/lib/action-result";
import { createAdminClient } from "@/lib/supabase/admin";
import { isPushConfigured, pushToUsers } from "@/lib/push";

export type PushSubscriptionInput = {
  endpoint: string;
  keys: { p256dh: string; auth: string };
};

const valid = (s: PushSubscriptionInput | null | undefined) =>
  !!s &&
  typeof s.endpoint === "string" &&
  s.endpoint.startsWith("https://") &&
  typeof s.keys?.p256dh === "string" &&
  typeof s.keys?.auth === "string";

/**
 * Remembers this browser for the signed-in user. Written with the service-role
 * client because the endpoint may already be on file for whoever was signed in
 * on this phone before, a row this user cannot see: the phone now rings for
 * the person signed in on it, and only them.
 */
export async function savePushSubscription(
  sub: PushSubscriptionInput,
  userAgent?: string
): Promise<ActionResult> {
  const ctx = await getSessionContext();
  if (!valid(sub)) return fail("ข้อมูลการแจ้งเตือนไม่ถูกต้อง");
  try {
    const { error } = await createAdminClient()
      .from("push_subscriptions")
      .upsert(
        {
          org_id: ctx.org.id,
          user_id: ctx.userId,
          endpoint: sub.endpoint,
          p256dh: sub.keys.p256dh,
          auth: sub.keys.auth,
          user_agent: userAgent?.slice(0, 300) ?? null,
        },
        { onConflict: "endpoint" }
      );
    if (error) return fail(error.message);
  } catch (e) {
    return fail(e instanceof Error ? e.message : "บันทึกไม่สำเร็จ");
  }
  return ok();
}

/** Forgets this browser (the user turned notifications off on it). */
export async function deletePushSubscription(endpoint: string): Promise<ActionResult> {
  const ctx = await getSessionContext();
  const { error } = await ctx.supabase
    .from("push_subscriptions")
    .delete()
    .eq("endpoint", endpoint)
    .eq("user_id", ctx.userId);
  if (error) return fail(error.message);
  return ok();
}

/** Sends the signed-in user a notification, to see that their phone gets it. */
export async function sendTestPush(): Promise<ActionResult> {
  const ctx = await getSessionContext();
  if (!isPushConfigured()) return fail("ระบบแจ้งเตือนยังไม่ได้ตั้งค่า (VAPID keys)");
  const sent = await pushToUsers([ctx.userId], {
    title: "ทดสอบการแจ้งเตือน",
    body: "ถ้าเห็นข้อความนี้ แปลว่ามือถือเครื่องนี้จะได้รับแจ้งเตือนงานใหม่และการเลื่อนนัด",
    url: "/my-jobs",
    tag: "test",
  });
  if (!sent) return fail("ส่งไม่สำเร็จ — ลองปิดแล้วเปิดการแจ้งเตือนใหม่");
  return ok();
}
