"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { MessageCircle } from "lucide-react";
import { cn } from "@/lib/utils";
import { createClient } from "@/lib/supabase/client";
import type { ChatMessage, ChatReaction, ChatRoom } from "@/lib/chat";

type ChatEvent = { message: ChatMessage } | { reaction: ChatReaction };
type Listener = (e: ChatEvent) => void;

type Chat = {
  /** The signed-in user; null until the browser has read the session. */
  me: string | null;
  /** Newest talk first; null until loaded. */
  rooms: ChatRoom[] | null;
  error: string | null;
  reload: () => Promise<void>;
  /** Goes up when live events may have been missed: ask again for what is shown. */
  pulse: number;
  /** Calls back for each message or reaction that is new or changed, in any room. */
  listen: (fn: Listener) => () => void;
};

const Ctx = createContext<Chat | null>(null);

export function useChat() {
  const chat = useContext(Ctx);
  if (!chat) throw new Error("useChat outside ChatProvider");
  return chat;
}

/**
 * The one live connection for chat, for the whole app: the badge in both top
 * bars and the page itself read from it. Row policies decide what arrives, so
 * the subscription names no room.
 */
export function ChatProvider({ children }: { children: React.ReactNode }) {
  const [supabase] = useState(createClient);
  const [me, setMe] = useState<string | null>(null);
  const [rooms, setRooms] = useState<ChatRoom[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pulse, setPulse] = useState(0);
  const listeners = useRef(new Set<Listener>());

  // Only the latest request counts: a slow early reply must not undo a later one.
  const turn = useRef(0);
  const reload = useCallback(async () => {
    const mine = ++turn.current;
    const { data, error } = await supabase.rpc("chat_inbox");
    if (mine !== turn.current) return;
    setError(error ? error.message : null);
    if (data) setRooms(data as ChatRoom[]);
  }, [supabase]);

  useEffect(() => {
    let channel: ReturnType<typeof supabase.channel> | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let gone = false;
    // A busy group sends several events at once: one reload covers them.
    const soon = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => void reload(), 250);
    };
    const tell = (e: ChatEvent) => listeners.current.forEach((fn) => fn(e));
    const onMessage = (p: { new: unknown }) => {
      tell({ message: p.new as ChatMessage });
      soon();
    };
    const onReaction = (p: { new: unknown }) => tell({ reaction: p.new as ChatReaction });
    (async () => {
      const { data } = await supabase.auth.getSession();
      const uid = data.session?.user.id;
      if (!uid || gone) return;
      setMe(uid);
      await reload();
      if (gone) return;
      channel = supabase
        .channel(`chat:${uid}`)
        .on("postgres_changes", { event: "INSERT", schema: "public", table: "chat_messages" }, onMessage)
        .on("postgres_changes", { event: "UPDATE", schema: "public", table: "chat_messages" }, onMessage)
        .on("postgres_changes", { event: "INSERT", schema: "public", table: "chat_reactions" }, onReaction)
        .on("postgres_changes", { event: "UPDATE", schema: "public", table: "chat_reactions" }, onReaction)
        // Someone read, or was added to a group.
        .on("postgres_changes", { event: "INSERT", schema: "public", table: "chat_members" }, soon)
        .on("postgres_changes", { event: "UPDATE", schema: "public", table: "chat_members" }, soon)
        .subscribe((status) => {
          // Also after a dropped connection comes back: fetch what was missed.
          if (status !== "SUBSCRIBED") return;
          soon();
          setPulse((n) => n + 1);
        });
    })();
    const onVisible = () => {
      if (document.visibilityState !== "visible") return;
      void reload();
      setPulse((n) => n + 1);
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      gone = true;
      if (timer) clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
      if (channel) void supabase.removeChannel(channel);
    };
  }, [supabase, reload]);

  const listen = useCallback((fn: Listener) => {
    listeners.current.add(fn);
    return () => void listeners.current.delete(fn);
  }, []);

  const value = useMemo(() => ({ me, rooms, error, reload, pulse, listen }), [me, rooms, error, reload, pulse, listen]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

/** Beside the bell: opens แชท, with how many messages are unread. */
export function ChatButton({ className }: { className?: string }) {
  const { rooms } = useChat();
  const active = usePathname() === "/chat";
  const unread = (rooms ?? []).reduce((n, r) => n + r.unread, 0);
  return (
    <Link
      href="/chat"
      title="แชท"
      aria-label={unread ? `แชท ยังไม่อ่าน ${unread} ข้อความ` : "แชท"}
      aria-current={active ? "page" : undefined}
      className={cn("relative", className, active && "text-primary")}
    >
      <MessageCircle className="h-5 w-5" />
      {unread ? (
        <span className="absolute right-1 top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[10px] font-semibold leading-none text-white tabular-nums">
          {unread > 99 ? "99+" : unread}
        </span>
      ) : null}
    </Link>
  );
}
