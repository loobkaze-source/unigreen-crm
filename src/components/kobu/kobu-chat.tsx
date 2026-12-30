"use client";

import { Fragment, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { RotateCcw, SendHorizontal, Square, X } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  KOBU_ERRORS,
  KOBU_LINKS,
  MAX_QUESTION,
  MAX_TURNS,
  type KobuChunk,
  type KobuError,
  type KobuMessage,
} from "@/lib/kobu/chat";
import type { KobuMood } from "./kobu-life";

type Line = KobuMessage & { id: number; failed?: boolean };

const SUGGESTIONS = ["เปิดเคสใหม่ทำยังไง", "สร้างใบงานจากเคสยังไง", "ปิดเคสไม่ได้ เพราะอะไร", "ลืมรหัสผ่านต้องทำยังไง"];

/** **bold** and [links](/to-our-pages); the rest is left as written. */
function rich(text: string) {
  return text.split(/(\*\*[^*]+\*\*|\[[^\]]+\]\([^)\s]+\))/g).map((bit, i) => {
    if (bit.startsWith("**") && bit.endsWith("**") && bit.length > 4) return <strong key={i}>{bit.slice(2, -2)}</strong>;
    const link = /^\[([^\]]+)\]\(([^)\s]+)\)$/.exec(bit);
    if (!link) return <Fragment key={i}>{bit}</Fragment>;
    if (!(link[2] in KOBU_LINKS)) return <Fragment key={i}>{link[1]}</Fragment>;
    return (
      <Link key={i} href={link[2]} className="font-medium text-primary underline underline-offset-2">
        {link[1]}
      </Link>
    );
  });
}

export function KobuChat({
  open,
  onClose,
  onMood,
}: {
  open: boolean;
  onClose: () => void;
  onMood: (mood: KobuMood) => void;
}) {
  const [lines, setLines] = useState<Line[]>([]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const running = useRef<AbortController | null>(null);
  const ids = useRef(0);
  const input = useRef<HTMLTextAreaElement>(null);
  const log = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (open) input.current?.focus({ preventScroll: true });
  }, [open]);
  useEffect(() => {
    log.current?.scrollTo({ top: log.current.scrollHeight });
  }, [lines, open]);
  useEffect(() => () => running.current?.abort(), []);

  async function ask(question: string) {
    const content = question.trim().slice(0, MAX_QUESTION);
    if (!content || busy) return;
    // What went wrong last time is ours to show, not part of the conversation.
    const said = lines.filter((l, i) => !l.failed && !lines[i + 1]?.failed && l.content);
    const history = [...said, { role: "user" as const, content }]
      .slice(-MAX_TURNS)
      .map(({ role, content }) => ({ role, content }));
    const reply = ++ids.current;
    const asked = ++ids.current;
    setLines((all) => [
      ...all,
      { id: asked, role: "user", content },
      { id: reply, role: "assistant", content: "" },
    ]);
    setDraft("");
    setBusy(true);
    onMood("think");

    const edit = (change: (l: Line) => Line) => setLines((all) => all.map((l) => (l.id === reply ? change(l) : l)));
    const fail = (e: KobuError) =>
      edit((l) => ({ ...l, failed: true, content: (l.content ? l.content + "\n\n" : "") + (KOBU_ERRORS[e] ?? KOBU_ERRORS.failed) }));
    const stop = new AbortController();
    running.current = stop;
    let got = false;
    try {
      const res = await fetch("/api/kobu", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: history }),
        signal: stop.signal,
      });
      // Signed out, the middleware answers with the login page instead.
      if (res.redirected) return fail("signed_out");
      if (!res.ok || !res.body) {
        const problem = (await res.json().catch(() => null)) as { error?: KobuError } | null;
        return fail(problem?.error ?? "failed");
      }
      const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
      let rest = "";
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        const rows = (rest + value).split("\n");
        rest = rows.pop() ?? "";
        for (const row of rows) {
          if (!row) continue;
          const chunk = JSON.parse(row) as KobuChunk;
          if ("error" in chunk) {
            got = true;
            fail(chunk.error);
          } else {
            if (!got) onMood("talk");
            got = true;
            edit((l) => ({ ...l, content: l.content + chunk.text }));
          }
        }
      }
      if (!got) fail("failed");
    } catch {
      if (!stop.signal.aborted) fail("failed");
      else if (!got) setLines((all) => all.filter((l) => l.id !== reply && l.id !== asked));
    } finally {
      // A conversation started over has a newer run in charge by now.
      if (running.current === stop) {
        running.current = null;
        setBusy(false);
        onMood("listen");
      }
    }
  }

  function startOver() {
    running.current?.abort();
    running.current = null;
    setLines([]);
    setBusy(false);
    onMood("listen");
    input.current?.focus();
  }

  return (
    <section
      id="kobu-chat"
      role="dialog"
      aria-label="ถาม KOBU"
      hidden={!open}
      onKeyDown={(e) => {
        if (e.key === "Escape" && !e.nativeEvent.isComposing) {
          e.stopPropagation();
          onClose();
        }
      }}
      className={cn(
        "h-[min(32rem,calc(100dvh-15.5rem))] min-h-64 w-96 flex-col overflow-hidden rounded-2xl border border-border bg-card text-card-foreground shadow-xl",
        open && "flex"
      )}
    >
      <header className="flex items-center gap-1 border-b border-border py-2 pl-4 pr-2">
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-semibold">ถาม KOBU</h2>
          <p className="truncate text-xs text-muted-foreground">ผู้ช่วย AI เรื่องวิธีใช้งานระบบ</p>
        </div>
        {lines.length > 0 ? (
          <button type="button" onClick={startOver} title="เริ่มคุยใหม่" aria-label="เริ่มคุยใหม่" className={ICON}>
            <RotateCcw className="h-4 w-4" />
          </button>
        ) : null}
        <button type="button" onClick={onClose} title="ปิด" aria-label="ปิด" className={ICON}>
          <X className="h-4 w-4" />
        </button>
      </header>

      <div ref={log} role="log" aria-busy={busy} className="flex-1 space-y-3 overflow-y-auto overscroll-contain p-4 text-sm leading-relaxed">
        <p className={cn(BUBBLE, "bg-muted")}>สวัสดีครับ ผมโคบุ สงสัยวิธีใช้งานตรงไหน ถามผมได้เลยครับ</p>
        {lines.length === 0 ? (
          <div className="flex flex-wrap gap-2">
            {SUGGESTIONS.map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => void ask(s)}
                className="rounded-full border border-border px-3 py-1.5 text-xs hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {s}
              </button>
            ))}
          </div>
        ) : null}
        {lines.map((l) =>
          l.role === "user" ? (
            <p key={l.id} className={cn(BUBBLE, "ml-auto bg-primary text-primary-foreground")}>
              {l.content}
            </p>
          ) : (
            <div key={l.id} className={cn(BUBBLE, "bg-muted")}>
              {l.content ? rich(l.content) : <span className="animate-pulse text-muted-foreground">กำลังเปิดคู่มือ…</span>}
            </div>
          )
        )}
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void ask(draft);
        }}
        className="border-t border-border p-3"
      >
        <div className="flex items-end gap-2">
          <textarea
            ref={input}
            value={draft}
            maxLength={MAX_QUESTION}
            rows={2}
            placeholder="พิมพ์คำถาม…"
            aria-label="คำถาม"
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                void ask(draft);
              }
            }}
            className="min-h-10 flex-1 resize-none rounded-md border border-input bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
          {busy ? (
            <button type="button" onClick={() => running.current?.abort()} title="หยุด" aria-label="หยุด" className={SEND}>
              <Square className="h-4 w-4" />
            </button>
          ) : (
            <button type="submit" disabled={!draft.trim()} title="ส่ง" aria-label="ส่ง" className={SEND}>
              <SendHorizontal className="h-4 w-4" />
            </button>
          )}
        </div>
        <p className="mt-2 text-[11px] text-muted-foreground">
          ตอบจากคู่มือด้วย AI อาจผิดได้ ไม่ต้องพิมพ์ข้อมูลลูกค้าหรือรหัสผ่าน
        </p>
      </form>
    </section>
  );
}

const BUBBLE = "w-fit max-w-[88%] whitespace-pre-wrap break-words rounded-2xl px-3.5 py-2";
const ICON =
  "flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
const SEND =
  "flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-primary text-primary-foreground hover:opacity-90 disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
