"use client";

import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ArrowLeft, FileText, Info, Paperclip, RotateCw, SendHorizontal, Trash2, X } from "lucide-react";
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
  MAX_BODY,
  PAGE,
  chatTag,
  isImage,
  type ChatMessage,
  type ChatPerson,
  type ChatRoom,
} from "@/lib/chat";
import { GroupModal } from "./chat-modals";
import { RoomAvatar, roomFace, type Outgoing } from "./chat-view";

/** Long enough for a page left open through a working day. */
const LINK_SECONDS = 12 * 60 * 60;

type Arrived = (m: ChatMessage) => void;

/** Both sides are the database's own UTC timestamps, so text order is time order. */
const byTime = (a: ChatMessage, b: ChatMessage) => (a.created_at < b.created_at ? -1 : a.created_at > b.created_at ? 1 : 0);

function merge(have: ChatMessage[], more: ChatMessage[]) {
  const map = new Map(have.map((m) => [m.id, m]));
  for (const m of more) map.set(m.id, m);
  return [...map.values()].sort(byTime);
}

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
  onDraft: (text: string) => void;
  onSend: (body: string, files: File[], arrived: Arrived) => void;
  onRetry: (item: Outgoing, arrived: Arrived) => void;
  onDiscard: (id: string) => void;
  onClose: () => void;
}) {
  const { reload, listen } = useChat();
  const [supabase] = useState(createClient);
  const [messages, setMessages] = useState<ChatMessage[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [more, setMore] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [info, setInfo] = useState(false);
  const [photo, setPhoto] = useState<number | null>(null);
  const [links, setLinks] = useState<Record<string, string>>({});
  const scroller = useRef<HTMLDivElement>(null);
  const face = roomFace(room, me, people);

  const arrived = useCallback<Arrived>((m) => setMessages((xs) => merge(xs ?? [], [m])), []);

  useEffect(
    () =>
      listen((m) => {
        if (m.room_id === room.id) arrived(m);
      }),
    [listen, arrived, room.id]
  );

  // The newest page: on opening, and whenever the list says there is something
  // newer than what is here (the connection slept, or a reply was lost).
  const newest = messages?.at(-1)?.created_at ?? "";
  const behind = messages === null || (room.last_at ?? "") > newest;
  useEffect(() => {
    if (!behind) return;
    let gone = false;
    (async () => {
      const { data, error } = await supabase
        .from("chat_messages")
        .select("*")
        .eq("room_id", room.id)
        .order("created_at", { ascending: false })
        .limit(PAGE);
      if (gone) return;
      setError(error ? error.message : null);
      if (!data) return;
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
  }, [supabase, room.id, room.last_at, behind]);

  async function loadOlder() {
    const oldest = messages?.[0];
    if (!oldest || loadingOlder || !more) return;
    setLoadingOlder(true);
    const { data, error } = await supabase
      .from("chat_messages")
      .select("*")
      .eq("room_id", room.id)
      .lt("created_at", oldest.created_at)
      .order("created_at", { ascending: false })
      .limit(PAGE);
    setLoadingOlder(false);
    if (error) return setError(error.message);
    setMore(data.length === PAGE);
    setMessages((xs) => merge(xs ?? [], data as ChatMessage[]));
  }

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

  // Pictures sit in a private bucket: ask for links to the ones not yet had.
  useEffect(() => {
    const need = (messages ?? []).flatMap((m) =>
      m.file_path && isImage(m.file_type) && !links[m.file_path] ? [m.file_path] : []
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

  const photos = useMemo(
    () =>
      (messages ?? []).flatMap((m) =>
        m.file_path && links[m.file_path] ? [{ id: m.id, url: links[m.file_path], caption: m.file_name }] : []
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
    arrived({ ...m, body: "", file_path: null, file_name: null, file_type: null, deleted_at: new Date().toISOString() });
  }

  function submit(body: string, files: File[]) {
    onSend(body, files, arrived);
    onDraft("");
    // The list is upside down (see below): 0 is the newest message.
    scroller.current?.scrollTo({ top: 0 });
  }

  const here = new Set((messages ?? []).map((m) => m.id));
  const waiting = outbox.filter((o) => !here.has(o.id));

  return (
    <section aria-label={`แชท ${face.name}`} className="flex min-w-0 flex-1 flex-col">
      <header className="flex h-14 shrink-0 items-center gap-2 border-b border-border px-2 md:px-4">
        <Button variant="ghost" size="icon" className="md:hidden" onClick={onClose} aria-label="กลับไปรายการแชท">
          <ArrowLeft className="h-5 w-5" />
        </Button>
        <RoomAvatar name={face.name} person={face.person} />
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-sm font-semibold">{face.name}</h2>
          <p className="truncate text-xs text-muted-foreground">
            {room.kind === "group" ? `สมาชิก ${room.members.length} คน` : face.person?.roles}
          </p>
        </div>
        {room.kind === "group" ? (
          <Button variant="ghost" size="icon" onClick={() => setInfo(true)} aria-label="ข้อมูลกลุ่ม" title="ข้อมูลกลุ่ม">
            <Info className="h-5 w-5" />
          </Button>
        ) : null}
      </header>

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
        className="flex min-h-0 flex-1 flex-col-reverse overflow-y-auto overscroll-contain bg-background"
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
                <p className="py-8 text-center text-sm text-muted-foreground">ยังไม่มีข้อความ เริ่มทักได้เลย</p>
              ) : null}
              {messages.map((m, i) => {
                const prev = messages[i - 1];
                const next = messages[i + 1];
                const newDay = !prev || bangkokDay(prev.created_at) !== bangkokDay(m.created_at);
                const mine = m.sender_id === me;
                const first = newDay || prev.sender_id !== m.sender_id;
                // The time and who has read it, once per run of messages.
                const last =
                  !next ||
                  next.sender_id !== m.sender_id ||
                  fmtTime(next.created_at) !== fmtTime(m.created_at) ||
                  bangkokDay(next.created_at) !== bangkokDay(m.created_at);
                const who = m.sender_id ? people.get(m.sender_id) : undefined;
                const readers = mine
                  ? room.members.filter((x) => x.id !== me && Date.parse(x.read) >= Date.parse(m.created_at)).length
                  : 0;
                const src = m.file_path ? links[m.file_path] : undefined;
                return (
                  <Fragment key={m.id}>
                    {newDay ? (
                      <div className="my-3 text-center text-xs text-muted-foreground">
                        {bangkokDay(m.created_at) === bangkokDay(new Date()) ? "วันนี้" : fmtDate(m.created_at)}
                      </div>
                    ) : null}
                    <div className={cn("group flex items-end gap-2", first ? "mt-3" : "mt-0.5", mine && "flex-row-reverse")}>
                      {mine ? null : first ? (
                        <Avatar name={who?.name ?? GONE} src={who?.avatar} className="h-8 w-8 self-start" />
                      ) : (
                        <span className="w-8 shrink-0" />
                      )}
                      <div className={cn("flex min-w-0 max-w-[78%] flex-col md:max-w-[65%]", mine ? "items-end" : "items-start")}>
                        {!mine && first && room.kind === "group" ? (
                          <span className="mb-0.5 max-w-full truncate text-xs text-muted-foreground">{who?.name ?? GONE}</span>
                        ) : null}
                        {m.deleted_at ? (
                          <Bubble quiet>ลบข้อความแล้ว</Bubble>
                        ) : (
                          <>
                            {m.file_path && isImage(m.file_type) ? (
                              <button
                                type="button"
                                disabled={!src}
                                onClick={() => setPhoto(photos.findIndex((p) => p.id === m.id))}
                                aria-label={`เปิดรูป ${m.file_name ?? ""}`}
                                className="flex min-h-24 min-w-24 items-center justify-center overflow-hidden rounded-xl border border-border bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                              >
                                {src ? (
                                  // eslint-disable-next-line @next/next/no-img-element -- a private, signed link
                                  <img src={src} alt={m.file_name ?? "รูปภาพ"} className="max-h-72 max-w-full object-contain" />
                                ) : (
                                  <Spinner />
                                )}
                              </button>
                            ) : m.file_path ? (
                              <button
                                type="button"
                                onClick={() => void openFile(m)}
                                className="flex max-w-full items-center gap-2 rounded-xl border border-border bg-card px-3 py-2.5 text-left text-sm hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                              >
                                <FileText className="h-5 w-5 shrink-0 text-primary" />
                                <span className="truncate">{m.file_name ?? "ไฟล์แนบ"}</span>
                              </button>
                            ) : null}
                            {m.body ? (
                              <Bubble mine={mine}>
                                <Words text={m.body} />
                              </Bubble>
                            ) : null}
                          </>
                        )}
                      </div>
                      <span className={cn("flex shrink-0 items-end gap-1 pb-0.5 text-[11px] leading-tight tabular-nums text-muted-foreground", mine && "flex-row-reverse text-right")}>
                        {last ? (
                          <span>
                            {readers && !m.deleted_at ? (
                              <span className="block">อ่านแล้ว{room.kind === "group" ? ` ${readers}` : ""}</span>
                            ) : null}
                            {fmtTime(m.created_at)}
                          </span>
                        ) : null}
                        {mine && !m.deleted_at ? (
                          <button
                            type="button"
                            onClick={() => void unsend(m)}
                            aria-label="ลบข้อความ"
                            title="ลบข้อความ"
                            className="rounded p-1 opacity-50 hover:text-destructive focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring can-hover:opacity-0 can-hover:group-hover:opacity-100"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        ) : null}
                      </span>
                    </div>
                  </Fragment>
                );
              })}
              {waiting.map((o) => (
                <div key={o.id} className="mt-1 flex flex-col items-end">
                  <div className={cn("max-w-[78%] md:max-w-[65%]", !o.error && "opacity-60")}>
                    <Bubble mine>{o.file ? o.file.name : o.body}</Bubble>
                  </div>
                  {o.error ? (
                    <div className="mt-1 flex flex-wrap items-center justify-end gap-1 text-xs text-destructive">
                      <span>{o.error}</span>
                      <Button variant="ghost" size="sm" onClick={() => onRetry(o, arrived)}>
                        <RotateCw className="h-3.5 w-3.5" /> ลองใหม่
                      </Button>
                      <Button variant="ghost" size="sm" onClick={() => onDiscard(o.id)}>
                        ทิ้ง
                      </Button>
                    </div>
                  ) : (
                    <span className="text-[11px] text-muted-foreground">กำลังส่ง…</span>
                  )}
                </div>
              ))}
            </>
          )}
        </div>
      </div>

      <Composer draft={draft} onDraft={onDraft} onSubmit={submit} />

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

function Bubble({ mine, quiet, children }: { mine?: boolean; quiet?: boolean; children: React.ReactNode }) {
  return (
    <div
      className={cn(
        "max-w-full whitespace-pre-wrap rounded-2xl px-3.5 py-2 text-sm [overflow-wrap:anywhere]",
        quiet
          ? "border border-dashed border-border italic text-muted-foreground"
          : mine
            ? "bg-primary text-primary-foreground"
            : "border border-border bg-card"
      )}
    >
      {children}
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

function Composer({
  draft,
  onDraft,
  onSubmit,
}: {
  draft: string;
  onDraft: (text: string) => void;
  onSubmit: (body: string, files: File[]) => void;
}) {
  const [files, setFiles] = useState<File[]>([]);
  const picker = useRef<HTMLInputElement>(null);
  const body = draft.trim();
  const ready = !!body || files.length > 0;

  function submit() {
    if (!ready) return;
    onSubmit(body, files);
    setFiles([]);
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
      className="shrink-0 border-t border-border p-2 md:p-3"
    >
      {files.length ? (
        <ul className="mb-2 flex flex-wrap gap-1.5">
          {files.map((f, i) => (
            <li key={i} className="flex max-w-full items-center gap-1 rounded-md bg-muted py-1 pl-2 pr-1 text-xs">
              <span className="max-w-48 truncate">{f.name}</span>
              <button
                type="button"
                onClick={() => setFiles((xs) => xs.filter((_, n) => n !== i))}
                aria-label={`เอา ${f.name} ออก`}
                className="rounded p-1 hover:bg-border"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      <div className="flex items-end gap-2">
        <input
          ref={picker}
          type="file"
          multiple
          hidden
          onChange={(e) => {
            const chosen = Array.from(e.target.files ?? []);
            e.target.value = "";
            setFiles((xs) => [...xs, ...chosen]);
          }}
        />
        <Button type="button" variant="ghost" size="icon" onClick={() => picker.current?.click()} aria-label="แนบรูปหรือไฟล์" title="แนบรูปหรือไฟล์">
          <Paperclip className="h-5 w-5" />
        </Button>
        {/* field-sizing grows it with the text; where a browser lacks that, it scrolls. */}
        <textarea
          rows={1}
          value={draft}
          maxLength={MAX_BODY}
          onChange={(e) => onDraft(e.target.value)}
          onPaste={(e) => {
            const pasted = Array.from(e.clipboardData.files);
            if (!pasted.length) return;
            e.preventDefault();
            setFiles((xs) => [...xs, ...pasted]);
          }}
          onKeyDown={(e) => {
            // Enter sends from a keyboard; under a thumb it is a new line.
            if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
            if (window.matchMedia("(pointer: coarse)").matches) return;
            e.preventDefault();
            submit();
          }}
          placeholder="พิมพ์ข้อความ"
          aria-label="ข้อความ"
          className="field-sizing-content max-h-36 min-h-(--control-h) w-full min-w-0 resize-none rounded-md border border-input bg-card px-3 py-1.5 text-sm leading-6 shadow-sm placeholder:text-muted-foreground focus-visible:border-ring focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:py-2.5 pointer-coarse:text-base"
        />
        <Button type="submit" size="icon" disabled={!ready} aria-label="ส่ง" title="ส่ง">
          <SendHorizontal className="h-5 w-5" />
        </Button>
      </div>
    </form>
  );
}
