import { bangkokDay, fmtDate, fmtTime } from "@/lib/format";

/** แชทภายใน (migration 0094): what the page, the badge and /api/chat agree on. */

export const CHAT_BUCKET = "chat-files";
export const MAX_BODY = 4000;
export const MAX_FILE_BYTES = 20 * 1024 * 1024;
/** Messages fetched at a time, going back. */
export const PAGE = 40;

export type ChatPerson = { id: string; name: string; avatar: string | null; roles: string };

/** One row of chat_inbox(). */
export type ChatRoom = {
  id: string;
  org_id: string;
  kind: "dm" | "group";
  name: string | null;
  created_at: string;
  members: { id: string; read: string }[];
  unread: number;
  last_at: string | null;
  last_sender: string | null;
  last_body: string | null;
  /** The type of the last message's file, "" if unknown, null if it has none. */
  last_file_type: string | null;
  last_deleted: boolean | null;
};

export type ChatMessage = {
  id: string;
  room_id: string;
  sender_id: string | null;
  body: string;
  file_path: string | null;
  file_name: string | null;
  file_type: string | null;
  created_at: string;
  deleted_at: string | null;
};

export type SendRequest = {
  id: string;
  room: string;
  body: string;
  file?: { path: string; name: string; type: string } | null;
};

/** Someone whose account has gone, or who has left the company. */
export const GONE = "อดีตผู้ใช้";

export const chatUrl = (room: string) => `/chat?room=${room}`;
/** The phone's notification for a room; a newer one replaces it. */
export const chatTag = (room: string) => `chat:${room}`;

/** Pictures every browser can draw; anything else is offered as a file. */
export const isImage = (type: string | null | undefined) =>
  !!type && /^image\/(jpeg|png|webp|gif|avif)$/.test(type);

export function fileWords(type: string | null | undefined) {
  return isImage(type) ? "ส่งรูปภาพ" : "ส่งไฟล์";
}

/** Today's messages by the clock, older ones by the day. */
export function shortWhen(iso: string) {
  return bangkokDay(iso) === bangkokDay(new Date()) ? fmtTime(iso) : fmtDate(iso).slice(0, 5);
}
