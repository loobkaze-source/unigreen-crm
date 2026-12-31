"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { BellOff, MessageCircle, Pin, SquarePen, Users } from "lucide-react";
import { cn } from "@/lib/utils";
import { createClient } from "@/lib/supabase/client";
import { shrinkImage } from "@/lib/image";
import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PushToggle } from "@/components/app/push-toggle";
import { Spinner } from "@/components/chat/spinner";
import { useChat } from "@/components/chat/chat-context";
import {
  CHAT_BUCKET,
  GONE,
  MAX_FILE_BYTES,
  chatUrl,
  fileWords,
  shortWhen,
  type ChatMessage,
  type ChatPerson,
  type ChatRoom,
  type SendRequest,
} from "@/lib/chat";
import { NewChatModal } from "./chat-modals";
import { RoomPanel } from "./room-panel";

/** A message on its way out, or one that could not go. */
export type Outgoing = {
  id: string;
  room: ChatRoom;
  body: string;
  file: File | null;
  /** Set once the file is up, so a retry does not send it again. */
  uploaded: SendRequest["file"];
  sticker: string | null;
  gif: string | null;
  reply: ChatMessage | null;
  at: string;
  error: string | null;
};

/** What can be sent in one go. */
export type Parcel = { body?: string; files?: File[]; sticker?: string; gif?: string; reply?: ChatMessage | null };

/** What a room is called and looks like to this user. */
export function roomFace(room: ChatRoom, me: string | null, people: Map<string, ChatPerson>) {
  if (room.kind === "group") return { name: room.name ?? "กลุ่ม", person: null };
  const other = room.members.find((m) => m.id !== me);
  const person = other ? (people.get(other.id) ?? null) : null;
  return { name: person?.name ?? GONE, person };
}

export function RoomAvatar({ name, person, className }: { name: string; person: ChatPerson | null; className?: string }) {
  if (person) return <Avatar name={name} src={person.avatar} className={className} />;
  return (
    <span className={cn("inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-accent text-primary", className)}>
      <Users className="h-4.5 w-4.5" />
    </span>
  );
}

/**
 * How much of the page a phone's keyboard covers, as --keyboard on `ref`. The
 * keyboard lies over the page without changing 100dvh, so without this it
 * would hide the box being typed in, or push the room's name off the top.
 */
function useKeyboardInset(ref: React.RefObject<HTMLDivElement | null>) {
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const measure = () => {
      // Pinched in, the visible part is smaller for another reason.
      const covered = vv.scale > 1.01 ? 0 : Math.max(0, Math.round(window.innerHeight - vv.height));
      const keyboard = covered > 120 ? covered : 0;
      ref.current?.style.setProperty("--keyboard", `${keyboard}px`);
      // iOS has slid the page up to show the box; it now fits without that.
      if (keyboard) window.scrollTo(0, 0);
    };
    measure();
    vv.addEventListener("resize", measure);
    return () => vv.removeEventListener("resize", measure);
  }, [ref]);
}

export function ChatView({ people: list, giphyKey }: { people: ChatPerson[]; giphyKey: string | null }) {
  const { me, rooms, error, reload } = useChat();
  const people = useMemo(() => new Map(list.map((p) => [p.id, p])), [list]);
  const openId = useSearchParams().get("room");
  const room = rooms?.find((r) => r.id === openId) ?? null;

  const frame = useRef<HTMLDivElement>(null);
  useKeyboardInset(frame);

  const [search, setSearch] = useState("");
  const [creating, setCreating] = useState(false);
  // Kept here, not in the room, so changing rooms loses neither.
  const [outbox, setOutbox] = useState<Outgoing[]>([]);
  const [drafts, setDrafts] = useState<Record<string, string>>({});

  // The address changes without asking the server for the page again. Going from
  // room to room replaces the entry, so "back" on a phone returns to the list.
  const go = useCallback(
    (id: string | null) => {
      const url = id ? chatUrl(id) : "/chat";
      if (id && !openId) window.history.pushState(null, "", url);
      else window.history.replaceState(null, "", url);
    },
    [openId]
  );

  async function opened(id: string) {
    await reload();
    setCreating(false);
    go(id);
  }

  // One after another, so they arrive in the order they were written.
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const deliver = useCallback((items: Outgoing[], arrived: (m: ChatMessage) => void) => {
    for (const item of items) {
      queue.current = queue.current.then(async () => {
        try {
          let file = item.uploaded;
          if (item.file && !file) {
            file = await upload(item.room, item.file);
            setOutbox((xs) => xs.map((x) => (x.id === item.id ? { ...x, uploaded: file } : x)));
          }
          const body: SendRequest = {
            id: item.id,
            room: item.room.id,
            body: item.body,
            file,
            sticker: item.sticker,
            gif: item.gif,
            reply: item.reply?.id,
          };
          const res = await fetch("/api/chat/send", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body),
          });
          const reply = (await res.json().catch(() => null)) as
            | { message?: ChatMessage | null; error?: string }
            | null;
          // Signed out, the answer is the login page: a success that sent nothing.
          if (res.redirected) throw new Error("หมดเวลาเข้าสู่ระบบ กรุณาเข้าสู่ระบบใหม่");
          if (!res.ok || !reply || !("message" in reply)) throw new Error(reply?.error ?? "ส่งไม่สำเร็จ");
          if (reply.message) arrived(reply.message);
          setOutbox((xs) => xs.filter((x) => x.id !== item.id));
        } catch (e) {
          const why = e instanceof TypeError ? "ส่งไม่สำเร็จ ตรวจสอบอินเทอร์เน็ต" : (e as Error).message;
          setOutbox((xs) => xs.map((x) => (x.id === item.id ? { ...x, error: why } : x)));
        }
      });
    }
  }, []);

  function send(to: ChatRoom, parcel: Parcel, arrived: (m: ChatMessage) => void) {
    const make = (part: Partial<Outgoing>): Outgoing => ({
      id: crypto.randomUUID(),
      room: to,
      body: "",
      file: null,
      uploaded: null,
      sticker: null,
      gif: null,
      reply: null,
      at: new Date().toISOString(),
      error: null,
      ...part,
    });
    const { body, files = [], sticker, gif, reply = null } = parcel;
    const items = [
      ...(body ? [make({ body })] : []),
      ...files.map((file) => make({ file })),
      ...(sticker ? [make({ sticker })] : []),
      ...(gif ? [make({ gif })] : []),
    ];
    if (items[0]) items[0].reply = reply;
    setOutbox((xs) => [...xs, ...items]);
    deliver(items, arrived);
  }

  function retry(item: Outgoing, arrived: (m: ChatMessage) => void) {
    setOutbox((xs) => xs.map((x) => (x.id === item.id ? { ...x, error: null } : x)));
    deliver([item], arrived);
  }

  const wanted = search.trim().toLowerCase();
  const shown = (rooms ?? [])
    .map((r) => ({ room: r, ...roomFace(r, me, people) }))
    .filter((x) => !wanted || x.name.toLowerCase().includes(wanted));

  return (
    // Exactly what is left between the bars, so only the messages scroll. On a
    // phone it runs edge to edge: the margins undo main's gutter and padding.
    <div
      ref={frame}
      className={cn(
        "-mb-4 -mt-4 flex overflow-hidden border-border bg-card sm:mb-0 sm:mt-0 sm:rounded-lg sm:border",
        "ml-[calc(-1*max(1rem,env(safe-area-inset-left)))] mr-[calc(-1*max(1rem,env(safe-area-inset-right)))] sm:mx-0",
        // The keyboard covers the tab bar, so it is one or the other.
        "h-[calc(100dvh-3.5rem-env(safe-area-inset-top)-max(var(--keyboard,0px),3.5rem+env(safe-area-inset-bottom)))] min-h-56",
        "sm:h-[calc(100dvh-5rem-env(safe-area-inset-top)-max(var(--keyboard,0px),4.5rem+env(safe-area-inset-bottom)))]",
        "desk:h-[calc(100dvh-6rem)]"
      )}
    >
      <section
        aria-label="รายการแชท"
        className={cn("w-full min-w-0 flex-col border-border md:flex md:w-80 md:shrink-0 md:border-r", openId ? "hidden" : "flex")}
      >
        <div className="flex items-center justify-between gap-2 px-4 pb-2 pt-3">
          <h1 className="text-lg font-bold">แชท</h1>
          <Button size="sm" onClick={() => setCreating(true)}>
            <SquarePen className="h-4 w-4" /> แชทใหม่
          </Button>
        </div>
        <div className="px-4 pb-3">
          <Input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="ค้นหาชื่อคนหรือกลุ่ม"
            aria-label="ค้นหาแชท"
          />
        </div>
        <div className="px-4">
          <PushToggle compact offer="เปิดแจ้งเตือนข้อความใหม่" />
        </div>
        {error ? (
          <p role="alert" className="mx-4 mb-3 rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">
            โหลดแชทไม่สำเร็จ: {error}
          </p>
        ) : null}
        {rooms === null ? (
          error ? null : (
            <div className="flex justify-center py-8">
              <Spinner />
            </div>
          )
        ) : shown.length === 0 ? (
          <p className="px-6 py-8 text-center text-sm text-muted-foreground">
            {wanted ? "ไม่พบแชทที่ค้นหา" : "ยังไม่มีแชท กด “แชทใหม่” เพื่อเริ่มคุย"}
          </p>
        ) : (
          <ul className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
            {shown.map(({ room: r, name, person }) => (
              <li key={r.id}>
                <button
                  type="button"
                  onClick={() => go(r.id)}
                  aria-current={r.id === openId ? "true" : undefined}
                  className={cn(
                    "flex w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-muted/60 focus-visible:bg-muted focus-visible:outline-none",
                    r.id === openId && "bg-accent hover:bg-accent"
                  )}
                >
                  <RoomAvatar name={name} person={person} className="h-12 w-12" />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline justify-between gap-2">
                      <span className="flex min-w-0 items-center gap-1">
                        <span className={cn("truncate text-sm", r.unread ? "font-semibold" : "font-medium")}>{name}</span>
                        {r.pinned ? <Pin aria-label="ปักหมุด" className="h-3 w-3 shrink-0 fill-current text-muted-foreground" /> : null}
                        {r.muted ? <BellOff aria-label="ปิดแจ้งเตือน" className="h-3 w-3 shrink-0 text-muted-foreground" /> : null}
                      </span>
                      {r.last_at ? (
                        <span className="shrink-0 text-[11px] tabular-nums text-muted-foreground">{shortWhen(r.last_at)}</span>
                      ) : null}
                    </span>
                    <span className="flex items-center justify-between gap-2">
                      <span className={cn("truncate text-xs", r.unread ? "text-foreground" : "text-muted-foreground")}>
                        {preview(r, me, people)}
                      </span>
                      {r.unread ? (
                        <span
                          aria-label={`ยังไม่อ่าน ${r.unread} ข้อความ`}
                          className="flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-[#06c755] px-1.5 text-[11px] font-bold text-black tabular-nums"
                        >
                          {r.unread > 99 ? "99+" : r.unread}
                        </span>
                      ) : null}
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      {room && me ? (
        <RoomPanel
          key={room.id}
          room={room}
          me={me}
          people={people}
          outbox={outbox.filter((o) => o.room.id === room.id)}
          draft={drafts[room.id] ?? ""}
          onDraft={(text) => setDrafts((d) => ({ ...d, [room.id]: text }))}
          giphyKey={giphyKey}
          onSend={(parcel, arrived) => send(room, parcel, arrived)}
          onRetry={retry}
          onDiscard={(id) => setOutbox((xs) => xs.filter((x) => x.id !== id))}
          onClose={() => go(null)}
        />
      ) : (
        <div className={cn("min-w-0 flex-1 flex-col items-center justify-center gap-3 p-6 text-center text-sm text-muted-foreground md:flex", openId ? "flex" : "hidden")}>
          {openId && rooms === null && !error ? (
            <Spinner />
          ) : openId ? (
            <>
              <p>ไม่พบห้องแชทนี้ หรือคุณไม่ได้อยู่ในห้อง</p>
              <Button variant="secondary" size="sm" onClick={() => go(null)}>
                กลับไปรายการแชท
              </Button>
            </>
          ) : (
            <>
              <MessageCircle className="h-10 w-10 opacity-40" />
              <p>เลือกแชททางซ้าย หรือเริ่มแชทใหม่</p>
            </>
          )}
        </div>
      )}

      {creating ? (
        <NewChatModal people={list.filter((p) => p.id !== me)} onClose={() => setCreating(false)} onOpened={opened} />
      ) : null}
    </div>
  );
}

function preview(r: ChatRoom, me: string | null, people: Map<string, ChatPerson>) {
  if (!r.last_at) return "ยังไม่มีข้อความ";
  const who =
    r.last_sender === me
      ? "คุณ: "
      : r.kind === "group"
        ? `${(r.last_sender && people.get(r.last_sender)?.name) || GONE}: `
        : "";
  if (r.last_deleted) return `${who}ลบข้อความแล้ว`;
  if (r.last_sticker) return `${who}ส่งสติกเกอร์`;
  if (r.last_gif) return `${who}ส่ง GIF`;
  return who + (r.last_body || fileWords(r.last_file_type));
}

async function upload(room: ChatRoom, original: File): Promise<NonNullable<SendRequest["file"]>> {
  // Shrinking redraws a picture, which would leave a GIF standing still.
  const file = original.type === "image/gif" ? original : await shrinkImage(original);
  if (file.size > MAX_FILE_BYTES) throw new Error("ไฟล์ใหญ่เกิน 20 MB");
  const ext = /\.([a-z0-9]{1,8})$/i.exec(file.name)?.[1]?.toLowerCase() ?? "bin";
  const path = `${room.org_id}/${room.id}/${crypto.randomUUID()}.${ext}`;
  const { error } = await createClient()
    .storage.from(CHAT_BUCKET)
    .upload(path, file, { cacheControl: "3600", upsert: false });
  if (error) throw new Error(`แนบไฟล์ไม่สำเร็จ: ${error.message}`);
  return { path, name: file.name, type: file.type };
}
