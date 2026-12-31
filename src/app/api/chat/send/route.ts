import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { pushToUsers } from "@/lib/push";
import {
  MAX_BODY,
  chatTag,
  chatUrl,
  saidWords,
  type ChatMessage,
  type SendRequest,
} from "@/lib/chat";

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/**
 * Posts one chat message, then tells the others' phones.
 *
 * A route rather than a server action: actions from one page run one after
 * another and hold up navigation, and a chat sends several in a row. The
 * database decides whether the sender may post there (chat_send, 0094).
 */
export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getClaims();
  const me = auth?.claims?.sub;
  if (!me) return Response.json({ error: "หมดเวลาเข้าสู่ระบบ กรุณาเข้าสู่ระบบใหม่" }, { status: 401 });

  const req = (await request.json().catch(() => null)) as SendRequest | null;
  if (
    !req ||
    !UUID.test(String(req.id)) ||
    !UUID.test(String(req.room)) ||
    typeof req.body !== "string" ||
    req.body.length > MAX_BODY
  )
    return Response.json({ error: "ข้อความไม่ถูกต้อง" }, { status: 400 });

  const { data, error } = await supabase.rpc("chat_send", {
    p_id: req.id,
    p_room: req.room,
    p_body: req.body,
    p_file_path: req.file?.path ?? null,
    p_file_name: req.file?.name ?? null,
    p_file_type: req.file?.type ?? null,
    p_sticker: req.sticker ?? null,
    p_gif: req.gif ?? null,
    p_reply: req.reply ?? null,
  });
  if (error) return Response.json({ error: error.message }, { status: 400 });

  // No row: a repeat of one that had arrived, whose notice has gone out.
  const message = (data as ChatMessage[] | null)?.[0];
  if (message) await notify(supabase, me, message);
  return Response.json({ message: message ?? null });
}

/** The message is saved by now, so nothing here may turn it into an error. */
async function notify(
  supabase: Awaited<ReturnType<typeof createClient>>,
  me: string,
  m: ChatMessage
) {
  try {
    const [room, members, sender] = await Promise.all([
      supabase.from("chat_rooms").select("kind, name").eq("id", m.room_id).single(),
      // The service key: who has muted the room is hidden from the others.
      createAdminClient()
        .from("chat_members")
        .select("user_id")
        .eq("room_id", m.room_id)
        .eq("muted", false)
        .neq("user_id", me),
      supabase.from("profiles").select("full_name").eq("id", me).maybeSingle(),
    ]);
    const who = sender.data?.full_name || "เพื่อนร่วมงาน";
    const said = saidWords(m);
    const group = room.data?.kind === "group";
    // No orgId: the bell is for the work's own notices; chat has its own badge.
    await pushToUsers((members.data ?? []).map((x) => x.user_id as string), {
      title: group ? (room.data?.name ?? "แชทกลุ่ม") : who,
      body: (group ? `${who}: ${said}` : said).slice(0, 180),
      url: chatUrl(m.room_id),
      tag: chatTag(m.room_id),
    });
  } catch (e) {
    console.error("chat: could not notify", e);
  }
}
