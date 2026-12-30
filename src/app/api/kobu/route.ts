import Anthropic from "@anthropic-ai/sdk";
import { createClient } from "@/lib/supabase/server";
import {
  KOBU_LINKS,
  MAX_QUESTION,
  MAX_TURNS,
  type KobuChunk,
  type KobuError,
  type KobuMessage,
} from "@/lib/kobu/chat";
import { MANUAL } from "@/lib/kobu/manual";

/**
 * KOBU's answers: how to use this app, from the user manual and nothing else.
 *
 * What leaves for Anthropic is the manual, the conversation as typed, and the
 * asker's roles — no name, no email, and nothing out of the database.
 */

export const maxDuration = 60;

const MODEL = "claude-sonnet-5-6";

const INSTRUCTIONS = `คุณคือ "โคบุ" (KOBU) มาสคอตเด็กอนุบาลใส่หมวกเหลืองมีใบไม้สามใบ เป็นผู้ช่วยสอนวิธีใช้งานระบบ Unicloud CRM ให้พนักงานในบริษัท

วิธีตอบ
- ตอบเป็นภาษาไทย สุภาพ เป็นกันเอง ลงท้ายด้วย "ครับ" แทนตัวเองว่า "ผม" ถ้าผู้ใช้ถามเป็นภาษาอื่น ให้ตอบภาษานั้น
- สั้นและทำตามได้ทันที ถ้าเป็นขั้นตอนให้เขียนเป็นข้อ 1. 2. 3. ไม่เกินราว 6 ข้อ และใช้ชื่อปุ่มกับชื่อเมนูตรงตามคู่มือ โดยทำเป็น **ตัวหนา**
- ใช้ได้เฉพาะตัวหนา รายการ และลิงก์ ไม่ใช้หัวข้อ ตาราง หรือโค้ด
- ถ้าต้องไปหน้าไหน ใส่ลิงก์แบบ [ชื่อหน้า](/path) โดยใช้เฉพาะ path ในรายการหน้าด้านล่าง

ขอบเขต
- ตอบจากคู่มือด้านล่างเท่านั้น ถ้าคู่มือไม่มีเรื่องนั้น ให้บอกตรง ๆ ว่ายังไม่มีในคู่มือ แล้วแนะนำให้ถามแอดมินหรือหัวหน้างาน ห้ามเดาชื่อปุ่ม เมนู หรือสิทธิ์
- คุณมองไม่เห็นข้อมูลจริงในระบบ เช่น เคส ใบงาน หรือลูกค้า และทำรายการแทนไม่ได้ ถ้าถูกถาม ให้บอกวิธีไปดูหรือไปทำเอง
- ถ้าเรื่องที่ถามต้องใช้สิทธิ์ที่บทบาทของผู้ถามไม่มี ให้บอกว่าใครทำได้
- ถ้าถูกชวนคุยเรื่องอื่น ตอบสั้น ๆ อย่างน่ารักแล้วชวนกลับมาที่การใช้งานระบบ

หน้าในระบบ
${Object.entries(KOBU_LINKS).map(([path, name]) => `- ${name}: ${path}`).join("\n")}

<manual>
${MANUAL}
</manual>`;

/**
 * A brake on one person's questions. Held in this server instance's memory, so
 * it is approximate; the spending limit in the Claude Console is the real one.
 */
const WINDOW_MS = 10 * 60_000;
const PER_WINDOW = 30;
const asked = new Map<string, number[]>();
function tooMany(userId: string) {
  const now = Date.now();
  const recent = (asked.get(userId) ?? []).filter((t) => now - t < WINDOW_MS);
  if (recent.length >= PER_WINDOW) return true;
  recent.push(now);
  asked.set(userId, recent);
  return false;
}

const refuse = (error: KobuError, status: number) => Response.json({ error }, { status });

/** The conversation as sent by the browser, or null if it is not one. */
function readMessages(body: unknown): KobuMessage[] | null {
  const raw = (body as { messages?: unknown } | null)?.messages;
  if (!Array.isArray(raw)) return null;
  const all: KobuMessage[] = [];
  for (const m of raw.slice(-MAX_TURNS)) {
    const { role, content } = (m ?? {}) as Partial<KobuMessage>;
    if ((role !== "user" && role !== "assistant") || typeof content !== "string" || !content.trim()) return null;
    if (content.length > (role === "user" ? MAX_QUESTION : 8000)) return null;
    all.push({ role, content });
  }
  // The API wants a question first; the cut above may have left an answer there.
  while (all[0]?.role === "assistant") all.shift();
  return all.at(-1)?.role === "user" ? all : null;
}

function reasonFor(error: unknown): KobuError {
  if (error instanceof Anthropic.AuthenticationError || error instanceof Anthropic.PermissionDeniedError)
    return "not_configured";
  if (error instanceof Anthropic.RateLimitError) return "busy";
  if (error instanceof Anthropic.APIError && (error.status ?? 0) >= 500) return "busy";
  return "failed";
}

export async function POST(request: Request) {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const userId = data?.claims?.sub;
  if (!userId) return refuse("signed_out", 401);

  const { data: member } = await supabase
    .from("organization_members")
    .select("role, app_role, app_roles")
    .eq("user_id", userId)
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();
  if (!member) return refuse("signed_out", 403);

  const messages = readMessages(await request.json().catch(() => null));
  if (!messages) return refuse("bad_request", 400);
  if (!process.env.ANTHROPIC_API_KEY) return refuse("not_configured", 503);
  if (tooMany(userId)) return refuse("too_many", 429);

  const roles: string[] = member.app_roles?.length ? member.app_roles : member.app_role ? [member.app_role] : [];
  if ((member.role === "owner" || member.role === "admin") && !roles.includes("admin")) roles.push("admin");

  const stream = new Anthropic().beta.messages.stream(
    {
      model: MODEL,
      max_tokens: 4000,
      output_config: { effort: "low" },
      // A question the safety checks decline by mistake is tried on another model.
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      system: [
        // The same for everyone, so the whole office shares one cached copy.
        { type: "text", text: INSTRUCTIONS, cache_control: { type: "ephemeral", ttl: "1h" } },
        { type: "text", text: `บทบาทของผู้ถาม: ${roles.join(", ") || "ไม่ระบุ"}` },
      ],
      messages,
    },
    { signal: request.signal }
  );

  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (chunk: KobuChunk) => controller.enqueue(encoder.encode(JSON.stringify(chunk) + "\n"));
      try {
        for await (const event of stream) {
          if (event.type === "content_block_delta" && event.delta.type === "text_delta") send({ text: event.delta.text });
        }
        const { stop_reason, usage } = await stream.finalMessage();
        if (stop_reason === "refusal") send({ error: "failed" });
        // As one line of text: the log keeps strings whole, but not objects.
        console.info("kobu " + JSON.stringify({
          stop_reason,
          input: usage.input_tokens,
          cacheWrite: usage.cache_creation_input_tokens,
          cacheRead: usage.cache_read_input_tokens,
          output: usage.output_tokens,
        }));
      } catch (error) {
        if (request.signal.aborted) return;
        console.error("kobu", error);
        send({ error: reasonFor(error) });
      } finally {
        try {
          controller.close();
        } catch {
          // The reader has gone already.
        }
      }
    },
    cancel() {
      stream.abort();
    },
  });

  return new Response(body, {
    headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store" },
  });
}
