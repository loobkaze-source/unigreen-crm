import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { CHAT_BUCKET } from "@/lib/chat";

/** Takes back one's own message, and removes its file for good. */
export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getClaims();
  if (!auth?.claims?.sub)
    return Response.json({ error: "หมดเวลาเข้าสู่ระบบ กรุณาเข้าสู่ระบบใหม่" }, { status: 401 });

  const req = (await request.json().catch(() => null)) as { id?: string } | null;
  const { data: path, error } = await supabase.rpc("chat_unsend", { p_id: req?.id });
  if (error) return Response.json({ error: error.message }, { status: 400 });

  if (path) {
    // Members have no delete right on the bucket, hence the service key.
    try {
      const { error: gone } = await createAdminClient().storage.from(CHAT_BUCKET).remove([path as string]);
      if (gone) throw gone;
    } catch (e) {
      console.error("chat: the message is gone but its file is not", path, e);
    }
  }
  return Response.json({ ok: true });
}
