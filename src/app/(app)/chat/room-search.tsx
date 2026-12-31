"use client";

import { useEffect, useState } from "react";
import { Search, X } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/chat/spinner";
import { shortWhen, type ChatMessage } from "@/lib/chat";

const LIMIT = 50;

/** Finds messages of one room by their words, newest first. Covers the messages while open. */
export function RoomSearch({
  room,
  nameOf,
  onPick,
  onClose,
}: {
  room: string;
  nameOf: (id: string | null) => string;
  onPick: (m: ChatMessage) => void;
  onClose: () => void;
}) {
  const [text, setText] = useState("");
  const [found, setFound] = useState<{ words: string; list: ChatMessage[]; error: string | null } | null>(null);
  const words = text.trim();

  useEffect(() => {
    if (!words) return;
    let gone = false;
    const timer = setTimeout(async () => {
      const { data, error } = await createClient()
        .from("chat_messages")
        .select("*")
        .eq("room_id", room)
        .is("deleted_at", null)
        // % _ and \\ are typed as themselves, not as wildcards.
        .ilike("body", `%${words.replace(/[\\%_]/g, "\\$&")}%`)
        .order("created_at", { ascending: false })
        .limit(LIMIT);
      if (!gone) setFound({ words, list: (data ?? []) as ChatMessage[], error: error?.message ?? null });
    }, 300);
    return () => {
      gone = true;
      clearTimeout(timer);
    };
  }, [room, words]);

  const ready = found?.words === words ? found : null;
  return (
    <div
      className="absolute inset-x-0 bottom-0 top-14 z-10 flex flex-col bg-card dark:bg-[#111]"
      onKeyDown={(e) => {
        if (e.key === "Escape") onClose();
      }}
    >
      <div className="flex items-center gap-1 p-2">
        <label className="flex h-10 min-w-0 flex-1 items-center gap-2 rounded-full bg-muted px-3.5 dark:bg-[#242426] focus-within:ring-2 focus-within:ring-ring">
          <Search className="h-4.5 w-4.5 shrink-0 text-muted-foreground" aria-hidden />
          <input
            type="search"
            autoFocus
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="ค้นหาข้อความในห้องนี้"
            aria-label="คำที่ค้นหาในห้อง"
            className="min-w-0 flex-1 bg-transparent text-sm placeholder:text-muted-foreground focus:outline-none pointer-coarse:text-base"
          />
        </label>
        <Button variant="ghost" size="icon" onClick={onClose} aria-label="ปิดการค้นหา">
          <X className="h-5 w-5" />
        </Button>
      </div>
      {!words ? null : !ready ? (
        <div className="flex justify-center py-8">
          <Spinner />
        </div>
      ) : ready.error ? (
        <p role="alert" className="px-4 py-6 text-center text-sm text-destructive">
          ค้นหาไม่สำเร็จ: {ready.error}
        </p>
      ) : !ready.list.length ? (
        <p className="px-4 py-6 text-center text-sm text-muted-foreground">ไม่พบข้อความที่ค้นหา</p>
      ) : (
        <ul aria-label="ข้อความที่พบ" className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
          {ready.list.map((m) => (
            <li key={m.id}>
              <button
                type="button"
                onClick={() => onPick(m)}
                className="w-full px-4 py-2.5 text-left hover:bg-muted/60 focus-visible:bg-muted focus-visible:outline-none"
              >
                <span className="flex justify-between gap-2 text-xs text-muted-foreground">
                  <span className="truncate">{nameOf(m.sender_id)}</span>
                  <span className="shrink-0 tabular-nums">{shortWhen(m.created_at)}</span>
                </span>
                <span className="line-clamp-2 text-sm [overflow-wrap:anywhere]">{m.body}</span>
              </button>
            </li>
          ))}
          {ready.list.length === LIMIT ? (
            <li className="px-4 py-3 text-center text-xs text-muted-foreground">แสดง {LIMIT} ข้อความล่าสุดที่พบ พิมพ์ให้ละเอียดขึ้นเพื่อหาข้อความที่เก่ากว่า</li>
          ) : null}
        </ul>
      )}
    </div>
  );
}
