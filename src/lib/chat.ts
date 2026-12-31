import { bangkokDay, fmtDate, fmtTime } from "@/lib/format";
import { stickerWords } from "@/lib/stickers";

/** แชทภายใน (migrations 0094 and 0095): what the page, the badge and /api/chat agree on. */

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
  /** This user's own settings for the room. */
  muted: boolean;
  pinned: boolean;
  last_at: string | null;
  last_sender: string | null;
  last_body: string | null;
  /** The type of the last message's file, "" if unknown, null if it has none. */
  last_file_type: string | null;
  last_deleted: boolean | null;
  last_sticker: boolean | null;
  last_gif: boolean | null;
};

export type ChatMessage = {
  id: string;
  room_id: string;
  sender_id: string | null;
  body: string;
  file_path: string | null;
  file_name: string | null;
  file_type: string | null;
  /** A slug of src/lib/stickers.ts. */
  sticker: string | null;
  /** A GIPHY id. */
  gif: string | null;
  reply_to: string | null;
  created_at: string;
  deleted_at: string | null;
  /** Read with the message; a live event about the message comes without it. */
  chat_reactions?: ChatReaction[];
};

/** One person's mark on a message; an empty one was taken back. */
export type ChatReaction = { message_id: string; user_id: string; emoji: string };

export const REACTIONS = ["👍", "❤️", "😆", "😮", "😢", "🙏"];

export type SendRequest = {
  id: string;
  room: string;
  body: string;
  file?: { path: string; name: string; type: string } | null;
  sticker?: string | null;
  gif?: string | null;
  reply?: string | null;
};

/** Someone whose account has gone, or who has left the company. */
export const GONE = "อดีตผู้ใช้";

export const chatUrl = (room: string) => `/chat?room=${room}`;
/** The phone's notification for a room; a newer one replaces it. */
export const chatTag = (room: string) => `chat:${room}`;

/** Pictures every browser can draw; anything else is offered as a file. */
export const isImage = (type: string | null | undefined) =>
  !!type && /^image\/(jpeg|png|webp|gif|avif)$/.test(type);

/** Recorded in the chat, or an audio file: played where it stands. */
export const isAudio = (type: string | null | undefined) => !!type?.startsWith("audio/");

export function fileWords(type: string | null | undefined) {
  if (isAudio(type)) return "ส่งข้อความเสียง";
  return isImage(type) ? "ส่งรูปภาพ" : "ส่งไฟล์";
}

/** A message in one line: for a phone's notice, or quoted in an answer to it. */
export function saidWords(m: Pick<ChatMessage, "body" | "file_type" | "sticker" | "gif">) {
  if (m.body) return m.body;
  if (m.sticker) return `ส่งสติกเกอร์ “${stickerWords(m.sticker)}”`;
  if (m.gif) return "ส่ง GIF";
  return fileWords(m.file_type);
}

/** Today's messages by the clock, older ones by the day. */
export function shortWhen(iso: string) {
  const day = bangkokDay(iso);
  if (day === bangkokDay(new Date())) return `${fmtTime(iso)} น.`;
  if (day === bangkokDay(new Date(Date.now() - 24 * 60 * 60 * 1000))) return "เมื่อวาน";
  return fmtDate(iso).slice(0, 5).replace("-", "/");
}
