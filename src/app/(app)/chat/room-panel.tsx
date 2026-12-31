"use client";

import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { Bell, BellOff, ChevronLeft, FileText, Info, Menu, MoreHorizontal, Pin, PinOff, RotateCw, Search, Share2, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { createClient } from "@/lib/supabase/client";
import { bangkokDay, fmtDate, fmtTime } from "@/lib/format";
import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { PhotoViewer } from "@/components/ui/photo-viewer";
import { Spinner } from "@/components/chat/spinner";
import { useChat } from "@/components/chat/chat-context";
import {
  CHAT_BUCKET,
  GONE,
  PAGE,
  chatTag,
  isAudio,
  isImage,
  saidWords,
  type ChatMessage,
  type ChatPerson,
  type ChatReaction,
  type ChatRoom,
} from "@/lib/chat";
import { gifUrl } from "@/lib/giphy";
import { stickerUrl, stickerWords } from "@/lib/stickers";
import { GroupModal } from "./chat-modals";
import { RoomAvatar, roomFace, type Outgoing, type Parcel } from "./chat-view";
import { Composer } from "./composer";
import { MessageMenu } from "./message-menu";
import { RoomSearch } from "./room-search";

/** Long enough for a page left open through a working day. */
const LINK_SECONDS = 12 * 60 * 60;

const COLUMNS = "*, chat_reactions(message_id, user_id, emoji)";

type Arrived = (m: ChatMessage) => void;

/** Both sides are the database's own UTC timestamps, so text order is time order. */
const byTime = (a: ChatMessage, b: ChatMessage) => (a.created_at < b.created_at ? -1 : a.created_at > b.created_at ? 1 : 0);

function merge(have: ChatMessage[], more: ChatMessage[]) {
  const map = new Map(have.map((m) => [m.id, m]));
  // A live event has no reactions with it: keep the ones already here.
  for (const m of more) map.set(m.id, { ...map.get(m.id), ...m });
  return [...map.values()].sort(byTime);
}

/** The same messages, with one person's mark changed. */
function marked(xs: ChatMessage[], r: ChatReaction) {
  return xs.map((m) =>
    m.id === r.message_id
      ? { ...m, chat_reactions: [...(m.chat_reactions ?? []).filter((x) => x.user_id !== r.user_id), r] }
      : m
  );
}

/** One to three emoji and nothing else are shown large. */
const FEW_EMOJI = (() => {
  try {
    return new RegExp("^\\p{RGI_Emoji}{1,3}$", "v");
  } catch {
    return /^\p{Extended_Pictographic}$/u; // a browser from before 2023
  }
})();

function clearNotice(room: string) {
  void navigator.serviceWorker
    ?.getRegistration()
    .then((r) => r?.getNotifications({ tag: chatTag(room) }))
    .then((ns) => ns?.forEach((n) => n.close()))
    .catch(() => {});
}

export function RoomPanel({
  room,
  me,
  people,
  outbox,
  draft,
  giphyKey,
  onDraft,
  onSend,
  onRetry,
  onDiscard,
  onClose,
}: {
  room: ChatRoom;
  me: string;
  people: Map<string, ChatPerson>;
  outbox: Outgoing[];
  draft: string;
  giphyKey: string | null;
  onDraft: (text: string) => void;
  onSend: (parcel: Parcel, arrived: Arrived) => void;
  onRetry: (item: Outgoing, arrived: Arrived) => void;
  onDiscard: (id: string) => void;
  onClose: () => void;
}) {
  const { reload, listen, pulse } = useChat();
  const [supabase] = useState(createClient);
  const [messages, setMessages] = useState<ChatMessage[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [more, setMore] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [info, setInfo] = useState(false);
  const [options, setOptions] = useState(false);
  const [finding, setFinding] = useState(false);
  const [target, setTarget] = useState<string | null>(null);
  const [photo, setPhoto] = useState<number | null>(null);
  const [links, setLinks] = useState<Record<string, string>>({});
  const [quoted, setQuoted] = useState<Record<string, ChatMessage>>({});
  const [menu, setMenu] = useState<{ id: string; x: number; y: number; touch?: boolean } | null>(null);
  const [replyTo, setReplyTo] = useState<string | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const face = roomFace(room, me, people);

  const arrived = useCallback<Arrived>((m) => setMessages((xs) => merge(xs ?? [], [m])), []);

  useEffect(
    () =>
      listen((e) => {
        if ("reaction" in e) setMessages((xs) => xs && marked(xs, e.reaction));
        else if (e.message.room_id === room.id) arrived(e.message);
      }),
    [listen, arrived, room.id]
  );

  // The newest page: on opening, and whenever the list says there is something
  // newer than what is here (the connection slept, or a reply was lost). After a
  // sleep also without that: a reaction may have been missed.
  const newest = messages?.at(-1)?.created_at ?? "";
  const behind = messages === null || (room.last_at ?? "") > newest;
  const beat = useRef(pulse);
  useEffect(() => {
    if (!behind && beat.current === pulse) return;
    let gone = false;
    (async () => {
      const { data, error } = await supabase
        .from("chat_messages")
        .select(COLUMNS)
        .eq("room_id", room.id)
        .order("created_at", { ascending: false })
        .limit(PAGE);
      if (gone) return;
      setError(error ? error.message : null);
      if (!data) return;
      beat.current = pulse;
      const page = data as ChatMessage[];
      setMessages((xs) => {
        // Nothing in common with a full page: more was missed than it holds, and
        // joining the two would hide the gap. Start again from the newest.
        const joins = !xs?.length || page.length < PAGE || page.some((m) => xs.some((x) => x.id === m.id));
        return merge(joins ? (xs ?? []) : [], page);
      });
      setMore((was) => (messages?.length ? was || page.length === PAGE : page.length === PAGE));
    })();
    return () => {
      gone = true;
    };
    // `messages` only tells a first load from a later one.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supabase, room.id, room.last_at, behind, pulse]);

  async function loadOlder() {
    const oldest = messages?.[0];
    if (!oldest || loadingOlder || !more) return;
    setLoadingOlder(true);
    const { data, error } = await supabase
      .from("chat_messages")
      .select(COLUMNS)
      .eq("room_id", room.id)
      .lt("created_at", oldest.created_at)
      .order("created_at", { ascending: false })
      .limit(PAGE);
    setLoadingOlder(false);
    if (error) return setError(error.message);
    setMore(data.length === PAGE);
    setMessages((xs) => merge(xs ?? [], data as ChatMessage[]));
  }

  /** Goes to a message found by searching, fetching all from it to what is here. */
  async function jump(m: ChatMessage) {
    setFinding(false);
    let oldest = messages?.[0]?.created_at;
    const got: ChatMessage[] = [];
    while (oldest && m.created_at < oldest) {
      const { data, error } = await supabase
        .from("chat_messages")
        .select(COLUMNS)
        .eq("room_id", room.id)
        .gte("created_at", m.created_at)
        .lt("created_at", oldest)
        .order("created_at", { ascending: false })
        .limit(1000);
      if (error) return setError(error.message);
      if (!data.length) break;
      got.push(...(data as ChatMessage[]));
      oldest = got.at(-1)!.created_at;
    }
    if (got.length) {
      setMore(true);
      setMessages((xs) => merge(xs ?? [], got));
    }
    setTarget(m.id);
  }

  // Once it is drawn: bring it to the middle, and mark it for a moment.
  useEffect(() => {
    if (!target) return;
    document.getElementById(`m-${target}`)?.scrollIntoView({ block: "center" });
    const timer = setTimeout(() => setTarget(null), 2500);
    return () => clearTimeout(timer);
  }, [target]);

  // Read: only while it is really on screen. `room` is new after every reload,
  // coming back to the tab included, so this looks again then.
  useEffect(() => {
    const last = messages?.at(-1);
    if (!last || !room.unread || document.visibilityState !== "visible") return;
    void supabase.rpc("chat_mark_read", { p_message: last.id }).then(({ error }) => {
      if (!error) void reload();
    });
    clearNotice(room.id);
  }, [supabase, reload, room, messages]);

  // The phone's notice for this room can come after the message was read here.
  useEffect(() => {
    const sw = navigator.serviceWorker;
    if (!sw) return;
    const onShown = (e: MessageEvent) => {
      if (e.data?.shown === chatTag(room.id)) clearNotice(room.id);
    };
    sw.addEventListener("message", onShown);
    return () => sw.removeEventListener("message", onShown);
  }, [room.id]);

  // Pictures and voices sit in a private bucket: ask for links to the ones not yet had.
  useEffect(() => {
    const need = (messages ?? []).flatMap((m) =>
      m.file_path && (isImage(m.file_type) || isAudio(m.file_type)) && !links[m.file_path] ? [m.file_path] : []
    );
    if (!need.length) return;
    let gone = false;
    void supabase.storage
      .from(CHAT_BUCKET)
      .createSignedUrls(need, LINK_SECONDS)
      .then(({ data }) => {
        const got = (data ?? []).flatMap((d) => (d.path && d.signedUrl ? [[d.path, d.signedUrl]] : []));
        if (!gone && got.length) setLinks((l) => ({ ...l, ...Object.fromEntries(got) }));
      });
    return () => {
      gone = true;
    };
  }, [supabase, messages, links]);

  // What is being answered may be further back than what is loaded.
  useEffect(() => {
    const here = new Set((messages ?? []).map((m) => m.id));
    const need = [
      ...new Set((messages ?? []).flatMap((m) => (m.reply_to && !here.has(m.reply_to) && !quoted[m.reply_to] ? [m.reply_to] : []))),
    ];
    if (!need.length) return;
    let gone = false;
    void supabase
      .from("chat_messages")
      .select("*")
      .in("id", need)
      .then(({ data }) => {
        if (!gone && data?.length) setQuoted((q) => ({ ...q, ...Object.fromEntries(data.map((m) => [m.id, m as ChatMessage])) }));
      });
    return () => {
      gone = true;
    };
  }, [supabase, messages, quoted]);

  const photos = useMemo(
    () =>
      (messages ?? []).flatMap((m) =>
        m.file_path && isImage(m.file_type) && links[m.file_path] ? [{ id: m.id, url: links[m.file_path], caption: m.file_name }] : []
      ),
    [messages, links]
  );

  async function openFile(m: ChatMessage) {
    if (!m.file_path) return;
    const { data, error } = await supabase.storage
      .from(CHAT_BUCKET)
      .createSignedUrl(m.file_path, 60);
    if (error) return setError(`เปิดไฟล์ไม่สำเร็จ: ${error.message}`);
    // Added here, not by the library: it encodes a Thai name twice.
    window.location.assign(`${data.signedUrl}&download=${encodeURIComponent(m.file_name ?? "")}`);
  }

  /** Hands a picture to the phone's own share sheet; without one, saves it. */
  async function share(m: ChatMessage) {
    const src = m.file_path && links[m.file_path];
    if (!src) return;
    try {
      const blob = await (await fetch(src)).blob();
      const files = [new File([blob], m.file_name ?? "รูปภาพ", { type: m.file_type ?? blob.type })];
      if (!navigator.canShare?.({ files })) return void openFile(m);
      await navigator.share({ files });
    } catch (e) {
      // Closed without choosing.
      if ((e as DOMException).name !== "AbortError") void openFile(m);
    }
  }

  async function unsend(m: ChatMessage) {
    if (!confirm("ลบข้อความนี้สำหรับทุกคน?")) return;
    const res = await fetch("/api/chat/unsend", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: m.id }),
    }).catch(() => null);
    if (!res?.ok) {
      const reply = (await res?.json().catch(() => null)) as { error?: string } | null;
      return setError(reply?.error ?? "ลบข้อความไม่สำเร็จ");
    }
    arrived({
      ...m,
      body: "",
      file_path: null,
      file_name: null,
      file_type: null,
      sticker: null,
      gif: null,
      reply_to: null,
      deleted_at: new Date().toISOString(),
    });
  }

  async function react(m: ChatMessage, emoji: string) {
    const before = m.chat_reactions?.find((r) => r.user_id === me)?.emoji ?? "";
    const mark = (e: string) => setMessages((xs) => xs && marked(xs, { message_id: m.id, user_id: me, emoji: e }));
    mark(emoji);
    const { error } = await supabase.rpc("chat_react", { p_message: m.id, p_emoji: emoji });
    if (!error) return;
    mark(before);
    setError(`แสดงความรู้สึกไม่สำเร็จ: ${error.message}`);
  }

  async function setRoom(change: { p_muted?: boolean; p_pinned?: boolean }) {
    const { error } = await supabase.rpc("chat_set_room", { p_room: room.id, p_muted: null, p_pinned: null, ...change });
    if (error) setError(`บันทึกไม่สำเร็จ: ${error.message}`);
    else await reload();
  }

  const nameOf = (id: string | null) => (id === me ? "คุณ" : ((id && people.get(id)?.name) ?? GONE));

  // A long press opens the menu. Android and a mouse's right button report one
  // themselves (contextmenu); an iPhone does not, so it is timed.
  const press = useRef<{ timer: ReturnType<typeof setTimeout>; x: number; y: number } | null>(null);
  const held = useRef(false);
  const letGo = () => {
    if (press.current) clearTimeout(press.current.timer);
    press.current = null;
  };
  const pressing = (m: ChatMessage) => {
    const show = (x: number, y: number, touch: boolean) => {
      held.current = touch;
      setMenu({ id: m.id, x, y, touch });
    };
    return {
      onContextMenu: (e: React.MouseEvent) => {
        // A link keeps the browser's own menu.
        if ((e.target as Element).closest("a")) return;
        e.preventDefault();
        const touch = !!press.current || held.current;
        letGo();
        show(e.clientX, e.clientY, touch);
      },
      onPointerDown: (e: React.PointerEvent) => {
        held.current = false;
        if (e.pointerType !== "touch") return;
        const { clientX: x, clientY: y } = e;
        letGo();
        press.current = {
          x,
          y,
          timer: setTimeout(() => show(x, y, true), 450),
        };
      },
      onPointerMove: (e: React.PointerEvent) => {
        const p = press.current;
        if (p && Math.hypot(e.clientX - p.x, e.clientY - p.y) > 10) letGo();
      },
      onPointerUp: letGo,
      onPointerCancel: letGo,
      // Letting go of a long press is not a tap on what is under it.
      onClickCapture: (e: React.MouseEvent) => {
        if (!held.current) return;
        held.current = false;
        e.preventDefault();
        e.stopPropagation();
      },
    };
  };

  const find = (id: string | null) => (id ? (messages?.find((m) => m.id === id) ?? quoted[id]) : undefined);
  const answered = find(replyTo);
  const reply = answered && !answered.deleted_at ? { message: answered, name: nameOf(answered.sender_id) } : null;
  const chosen = find(menu?.id ?? null);

  function submit(parcel: Parcel) {
    onSend({ ...parcel, reply: reply?.message }, arrived);
    setReplyTo(null);
    // A sticker goes on its own; what was being typed stays.
    if (parcel.body) onDraft("");
    // The list is upside down (see below): 0 is the newest message.
    scroller.current?.scrollTo({ top: 0 });
  }

  const here = new Set((messages ?? []).map((m) => m.id));
  const waiting = outbox.filter((o) => !here.has(o.id));

  return (
    <section aria-label={`แชท ${face.name}`} className="relative flex min-w-0 flex-1 flex-col">
      <header className="flex h-14 shrink-0 items-center gap-1 px-1 dark:bg-[#1a1a1a] md:gap-2 md:px-4">
        <Button variant="ghost" size="icon" className="md:hidden" onClick={onClose} aria-label="กลับไปรายการแชท">
          <ChevronLeft className="h-7 w-7" />
        </Button>
        <span className="hidden md:block">
          <RoomAvatar name={face.name} person={face.person} />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="flex items-center gap-1.5 text-lg font-medium md:text-base md:font-semibold">
            <span className="truncate">{face.name}</span>
            {room.kind === "group" ? <span className="shrink-0">({room.members.length})</span> : null}
            {room.muted ? <BellOff aria-label="ปิดแจ้งเตือนอยู่" className="h-4 w-4 shrink-0 text-muted-foreground" /> : null}
          </h2>
          {face.person?.roles ? <p className="hidden truncate text-xs text-muted-foreground md:block">{face.person.roles}</p> : null}
        </div>
        <Button variant="ghost" size="icon" onClick={() => setFinding((v) => !v)} aria-expanded={finding} aria-label="ค้นหาข้อความ" title="ค้นหาข้อความ">
          <Search className="h-5.5 w-5.5" />
        </Button>
        <Button variant="ghost" size="icon" onClick={() => setOptions(true)} aria-expanded={options} aria-label="เมนูห้องแชท" title="เมนูห้องแชท">
          <Menu className="h-6 w-6" />
        </Button>
      </header>
      {options ? (
        <RoomOptions
          onClose={() => setOptions(false)}
          items={[
            {
              icon: room.pinned ? PinOff : Pin,
              text: room.pinned ? "เลิกปักหมุด" : "ปักหมุดไว้บนสุด",
              run: () => void setRoom({ p_pinned: !room.pinned }),
            },
            {
              icon: room.muted ? Bell : BellOff,
              text: room.muted ? "เปิดแจ้งเตือนห้องนี้" : "ปิดแจ้งเตือนห้องนี้",
              run: () => void setRoom({ p_muted: !room.muted }),
            },
            ...(room.kind === "group" ? [{ icon: Info, text: "ข้อมูลกลุ่ม", run: () => setInfo(true) }] : []),
          ]}
        />
      ) : null}
      {finding ? <RoomSearch room={room.id} nameOf={nameOf} onPick={(m) => void jump(m)} onClose={() => setFinding(false)} /> : null}

      {error ? (
        <p role="alert" className="flex shrink-0 items-center gap-2 bg-destructive/10 px-4 py-2 text-sm text-destructive">
          <span className="min-w-0 flex-1">{error}</span>
          <button type="button" onClick={() => setError(null)} aria-label="ปิดข้อความ">
            <X className="h-4 w-4" />
          </button>
        </p>
      ) : null}

      {/* col-reverse makes the browser hold the bottom: new messages and
          pictures that load late push upwards, and older ones added at the top
          move nothing. */}
      <div
        ref={scroller}
        onScroll={(e) => {
          const el = e.currentTarget;
          if (el.scrollHeight - el.clientHeight + el.scrollTop < 200) void loadOlder();
        }}
        className="flex min-h-0 flex-1 flex-col-reverse overflow-y-auto overscroll-contain bg-[#9bb5d6] dark:bg-[#1a1a1a]"
      >
        <div role="log" aria-label="ข้อความ" className="px-3 py-3 md:px-4">
          {messages === null ? (
            error ? null : (
              <div className="flex justify-center py-8">
                <Spinner />
              </div>
            )
          ) : (
            <>
              {more ? (
                <div className="flex justify-center pb-3">
                  <Button variant="ghost" size="sm" disabled={loadingOlder} onClick={() => void loadOlder()}>
                    {loadingOlder ? "กำลังโหลด…" : "ดูข้อความก่อนหน้า"}
                  </Button>
                </div>
              ) : null}
              {messages.length === 0 && !waiting.length ? (
                <p className="py-8 text-center text-sm text-slate-900 dark:text-slate-300">ยังไม่มีข้อความ เริ่มทักได้เลย</p>
              ) : null}
              {messages.map((m, i) => {
                const prev = messages[i - 1];
                const next = messages[i + 1];
                const newDay = !prev || bangkokDay(prev.created_at) !== bangkokDay(m.created_at);
                const mine = m.sender_id === me;
                const first = newDay || prev.sender_id !== m.sender_id || !!prev.deleted_at;
                // The time and who has read it, once per run of messages.
                const last =
                  !next ||
                  !!next.deleted_at ||
                  next.sender_id !== m.sender_id ||
                  fmtTime(next.created_at) !== fmtTime(m.created_at) ||
                  bangkokDay(next.created_at) !== bangkokDay(m.created_at);
                const who = m.sender_id ? people.get(m.sender_id) : undefined;
                const readers = mine
                  ? room.members.filter((x) => x.id !== me && Date.parse(x.read) >= Date.parse(m.created_at)).length
                  : 0;
                const day = newDay ? (
                  <Pill>{bangkokDay(m.created_at) === bangkokDay(new Date()) ? "วันนี้" : fmtDate(m.created_at)}</Pill>
                ) : null;
                if (m.deleted_at)
                  return (
                    <Fragment key={m.id}>
                      {day}
                      <Pill>{nameOf(m.sender_id)} ลบข้อความแล้ว</Pill>
                    </Fragment>
                  );
                const marks = (m.chat_reactions ?? []).filter((r) => r.emoji);
                const original = find(m.reply_to);
                return (
                  <Fragment key={m.id}>
                    {day}
                    <div id={`m-${m.id}`} className={cn(
                        "group -mx-1 flex items-end gap-1.5 rounded-2xl px-1 transition-colors duration-500",
                        first ? "mt-3" : "mt-1",
                        mine && "flex-row-reverse",
                        target === m.id && "bg-yellow-300/50 dark:bg-yellow-300/20"
                      )}>
                      {mine ? null : first ? (
                        <Avatar name={who?.name ?? GONE} src={who?.avatar} className="h-9 w-9 self-start" />
                      ) : (
                        <span className="w-9 shrink-0" />
                      )}
                      <div
                        {...pressing(m)}
                        className={cn(
                          "flex min-w-0 max-w-[72%] flex-col md:max-w-[65%]",
                          // Under a thumb a long press is for the menu, not for selecting.
                          "pointer-coarse:select-none pointer-coarse:[-webkit-touch-callout:none]",
                          mine ? "items-end" : "items-start"
                        )}
                      >
                        {!mine && first && room.kind === "group" ? (
                          <span className="mb-0.5 max-w-full truncate text-xs text-slate-900 dark:text-slate-300">{who?.name ?? GONE}</span>
                        ) : null}
                        {m.reply_to ? (
                          <button
                            type="button"
                            onClick={() => document.getElementById(`m-${m.reply_to}`)?.scrollIntoView({ block: "center", behavior: "smooth" })}
                            className="mb-0.5 max-w-full rounded-xl bg-white/60 px-3 py-1.5 text-left text-xs text-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:bg-white/10 dark:text-slate-300"
                          >
                            <span className="block truncate font-semibold">{original ? nameOf(original.sender_id) : "…"}</span>
                            <span className="line-clamp-2 [overflow-wrap:anywhere]">
                              {!original ? "…" : original.deleted_at ? "ข้อความถูกลบแล้ว" : saidWords(original)}
                            </span>
                          </button>
                        ) : null}
                        <Content
                          m={m}
                          mine={mine}
                          tail={first}
                          src={m.file_path ? links[m.file_path] : undefined}
                          onPhoto={() => setPhoto(photos.findIndex((p) => p.id === m.id))}
                          onFile={() => void openFile(m)}
                        />
                        {marks.length ? (
                          <button
                            type="button"
                            onClick={(e) => setMenu({ id: m.id, x: e.clientX, y: e.clientY })}
                            aria-label={`ความรู้สึก ${marks.length} คน: ${marks.map((r) => `${nameOf(r.user_id)} ${r.emoji}`).join(", ")}`}
                            className="relative z-10 -mt-1.5 flex items-center gap-0.5 rounded-full border border-border bg-card px-1.5 py-0.5 text-sm leading-none shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          >
                            {[...new Set(marks.map((r) => r.emoji))].join("")}
                            {marks.length > 1 ? <span className="text-xs tabular-nums">{marks.length}</span> : null}
                          </button>
                        ) : null}
                      </div>
                      <span className={cn("flex shrink-0 gap-0.5 pb-0.5 text-[11px] leading-tight tabular-nums text-slate-900 dark:text-slate-300", isImage(m.file_type) ? cn("flex-col", mine ? "items-end text-right" : "items-start") : cn("items-end", mine && "flex-row-reverse text-right"))}>
                        {isImage(m.file_type) ? (
                          <button
                            type="button"
                            onClick={() => void share(m)}
                            aria-label={`แชร์รูป ${m.file_name ?? ""}`}
                            title="แชร์รูป"
                            className="mb-1 flex h-10 w-10 items-center justify-center self-center rounded-full bg-black/15 hover:bg-black/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:bg-black/40 dark:text-white"
                          >
                            <Share2 className="h-4.5 w-4.5" />
                          </button>
                        ) : null}
                        {last ? (
                          <span>
                            {readers ? <span className="block">อ่านแล้ว{room.kind === "group" ? ` ${readers}` : ""}</span> : null}
                            {fmtTime(m.created_at)} น.
                          </span>
                        ) : null}
                        {/* The way in for a mouse, a keyboard and a screen reader. */}
                        <button
                          type="button"
                          onClick={(e) => {
                            const r = e.currentTarget.getBoundingClientRect();
                            setMenu({ id: m.id, x: r.x + r.width / 2, y: r.bottom });
                          }}
                          aria-label="ตัวเลือกข้อความ"
                          aria-haspopup="dialog"
                          className="sr-only rounded-full p-1 hover:bg-black/10 focus-visible:not-sr-only focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring can-hover:not-sr-only can-hover:p-1 can-hover:opacity-0 can-hover:focus-visible:opacity-100 can-hover:group-hover:opacity-100"
                        >
                          <MoreHorizontal className="h-4 w-4" />
                        </button>
                      </span>
                    </div>
                  </Fragment>
                );
              })}
              {waiting.map((o) => (
                <div key={o.id} className="mt-1 flex flex-col items-end">
                  <div className={cn("flex max-w-[72%] flex-col items-end md:max-w-[65%]", !o.error && "opacity-60")}>
                    {o.sticker || o.gif ? <Picture sticker={o.sticker} gif={o.gif} /> : <Bubble mine>{o.file ? o.file.name : o.body}</Bubble>}
                  </div>
                  {o.error ? (
                    <div className="mt-1 flex flex-wrap items-center justify-end gap-1 rounded-lg bg-card px-2 py-1 text-xs text-destructive">
                      <span>{o.error}</span>
                      <Button variant="ghost" size="sm" onClick={() => onRetry(o, arrived)}>
                        <RotateCw className="h-3.5 w-3.5" /> ลองใหม่
                      </Button>
                      <Button variant="ghost" size="sm" onClick={() => onDiscard(o.id)}>
                        ทิ้ง
                      </Button>
                    </div>
                  ) : (
                    <span className="text-[11px] text-slate-900 dark:text-slate-300">กำลังส่ง…</span>
                  )}
                </div>
              ))}
            </>
          )}
        </div>
      </div>

      <Composer
        draft={draft}
        giphyKey={giphyKey}
        reply={reply}
        onDraft={onDraft}
        onNoReply={() => setReplyTo(null)}
        onSend={submit}
      />
      {menu && chosen && !chosen.deleted_at ? (
        <MessageMenu
          message={chosen}
          at={menu}
          me={me}
          people={people}
          onReact={(emoji) => void react(chosen, emoji)}
          onReply={() => setReplyTo(chosen.id)}
          onUnsend={() => void unsend(chosen)}
          onClose={() => setMenu(null)}
        />
      ) : null}

      <PhotoViewer photos={photos} index={photo} onClose={() => setPhoto(null)} onIndexChange={setPhoto} />
      {info ? (
        <GroupModal
          room={room}
          me={me}
          people={people}
          onClose={() => setInfo(false)}
          onChanged={reload}
          onLeft={onClose}
        />
      ) : null}
    </section>
  );
}

/** What can be done with the room, under the ☰ button. */
function RoomOptions({
  items,
  onClose,
}: {
  items: { icon: typeof Pin; text: string; run: () => void }[];
  onClose: () => void;
}) {
  return (
    <div
      className="absolute inset-0 z-20"
      onClick={onClose}
      onKeyDown={(e) => {
        if (e.key === "Escape") onClose();
      }}
    >
      <div role="group" aria-label="ตัวเลือกห้องแชท" className="absolute right-2 top-13 w-60 overflow-hidden rounded-xl border border-border bg-card shadow-xl">
        {items.map(({ icon: Icon, text, run }, i) => (
          <button
            key={text}
            type="button"
            autoFocus={i === 0}
            onClick={run}
            className="flex h-12 w-full items-center gap-3 px-4 text-left text-sm hover:bg-muted focus-visible:bg-muted focus-visible:outline-none"
          >
            <Icon className="h-5 w-5" /> {text}
          </button>
        ))}
      </div>
    </div>
  );
}

/** A note in the middle: the day, or that something was taken back. */
function Pill({ children }: { children: React.ReactNode }) {
  return (
    <div className="my-3 text-center">
      <span className="inline-block max-w-full truncate rounded-full bg-slate-900/40 px-3.5 py-1 text-xs text-white dark:bg-black/40">{children}</span>
    </div>
  );
}

function Picture({ sticker, gif }: { sticker: string | null; gif: string | null }) {
  return sticker ? (
    // eslint-disable-next-line @next/next/no-img-element -- moving, which the optimizer would stop
    <img src={stickerUrl(sticker)} alt={`สติกเกอร์ ${stickerWords(sticker)}`} width={150} height={150} draggable={false} className="h-[150px] w-[150px]" />
  ) : gif ? (
    // eslint-disable-next-line @next/next/no-img-element -- GIPHY wants its own address used
    <img src={gifUrl(gif)} alt="GIF" width={200} draggable={false} className="min-h-20 max-w-full rounded-2xl bg-white/40" />
  ) : null;
}

function Content({
  m,
  mine,
  tail,
  src,
  onPhoto,
  onFile,
}: {
  m: ChatMessage;
  mine: boolean;
  tail: boolean;
  src: string | undefined;
  onPhoto: () => void;
  onFile: () => void;
}) {
  if (m.sticker || m.gif) return <Picture sticker={m.sticker} gif={m.gif} />;
  return (
    <>
      {m.file_path && isImage(m.file_type) ? (
        <button
          type="button"
          disabled={!src}
          onClick={onPhoto}
          aria-label={`เปิดรูป ${m.file_name ?? ""}`}
          className="flex min-h-24 min-w-24 items-center justify-center overflow-hidden rounded-2xl bg-white/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {src ? (
            // eslint-disable-next-line @next/next/no-img-element -- a private, signed link
            <img src={src} alt={m.file_name ?? "รูปภาพ"} draggable={false} className="max-h-72 max-w-full object-contain" />
          ) : (
            <Spinner />
          )}
        </button>
      ) : m.file_path && isAudio(m.file_type) ? (
        <audio
          controls
          preload="metadata"
          src={src}
          aria-label="ข้อความเสียง"
          className="h-11 w-64 max-w-full"
          // Its own buttons: holding one is not a long press on the message.
          onPointerDown={(e) => e.stopPropagation()}
        />
      ) : m.file_path ? (
        <button
          type="button"
          onClick={onFile}
          className="flex max-w-full items-center gap-2 rounded-2xl bg-card px-3 py-2.5 text-left text-sm hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <FileText className="h-5 w-5 shrink-0 text-primary" />
          <span className="truncate">{m.file_name ?? "ไฟล์แนบ"}</span>
        </button>
      ) : null}
      {!m.body ? null : FEW_EMOJI.test(m.body) ? (
        <span className="text-5xl leading-tight">{m.body}</span>
      ) : (
        <Bubble mine={mine} tail={tail}>
          <Words text={m.body} />
        </Bubble>
      )}
    </>
  );
}

function Bubble({ mine, tail, children }: { mine?: boolean; tail?: boolean; children: React.ReactNode }) {
  return (
    <div
      className={cn(
        "relative max-w-full whitespace-pre-wrap rounded-2xl px-3 py-2 text-sm [overflow-wrap:anywhere]",
        mine
          ? "bg-[#8de36f] text-black dark:bg-[#5fb653]"
          : "bg-white text-black dark:bg-[#2c2c2e] dark:text-white",
        tail && "before:absolute before:top-2 before:h-3 before:w-3 before:rotate-45 before:rounded-[2px] before:bg-inherit",
        tail && (mine ? "before:-right-1" : "before:-left-1")
      )}
    >
      {/* Above the tail, which is a corner of a square behind it. */}
      <span className="relative">{children}</span>
    </div>
  );
}

/** The text, with web addresses made into links. A page of this app opens here. */
function Words({ text }: { text: string }) {
  return text.split(/(https?:\/\/[^\s<>"]+)/).map((part, i) => {
    if (i % 2 === 0) return part;
    const href = part.replace(/[.,!?;:)\]]+$/, "");
    const inside = href.startsWith(`${window.location.origin}/`);
    return (
      <Fragment key={i}>
        {inside ? (
          <Link href={href.slice(window.location.origin.length)} className="underline underline-offset-2">
            {href}
          </Link>
        ) : (
          <a href={href} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">
            {href}
          </a>
        )}
        {part.slice(href.length)}
      </Fragment>
    );
  });
}
