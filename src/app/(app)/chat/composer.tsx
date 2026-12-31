"use client";

import { useEffect, useRef, useState } from "react";
import { Camera, ChevronRight, Image as ImageIcon, Mic, Plus, SendHorizontal, Smile, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { MAX_BODY, saidWords, type ChatMessage } from "@/lib/chat";
import type { Parcel } from "./chat-view";
import { StickerPanel } from "./sticker-panel";
import { VoiceRecorder, canRecord } from "./voice-recorder";

export function Composer({
  draft,
  giphyKey,
  reply,
  onDraft,
  onNoReply,
  onSend,
}: {
  draft: string;
  giphyKey: string | null;
  /** The message being answered, and whose it is. */
  reply: { message: ChatMessage; name: string } | null;
  onDraft: (text: string) => void;
  onNoReply: () => void;
  onSend: (parcel: Parcel) => void;
}) {
  const [files, setFiles] = useState<File[]>([]);
  const [panel, setPanel] = useState(false);
  const [recording, setRecording] = useState(false);
  // On a phone the buttons make way for the text, until asked for again.
  const [tools, setTools] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const picture = useRef<HTMLInputElement>(null);
  const camera = useRef<HTMLInputElement>(null);
  const gif = useRef<HTMLInputElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const body = draft.trim();
  const ready = !!body || files.length > 0;
  const tucked = !!draft && !tools;

  const answering = reply?.message.id;
  useEffect(() => {
    if (answering) box.current?.focus();
  }, [answering]);

  function submit() {
    if (!ready) return;
    onSend({ body, files });
    setFiles([]);
    setTools(false);
  }

  function insert(emoji: string) {
    const el = box.current;
    const from = el?.selectionStart ?? draft.length;
    const to = el?.selectionEnd ?? draft.length;
    const text = draft.slice(0, from) + emoji + draft.slice(to);
    if (text.length > MAX_BODY) return;
    onDraft(text);
    // After the new text is in; no focus, which would bring up the keyboard.
    requestAnimationFrame(() => el?.setSelectionRange(from + emoji.length, from + emoji.length));
  }

  const chosen = (e: React.ChangeEvent<HTMLInputElement>) => {
    const more = Array.from(e.target.files ?? []);
    e.target.value = "";
    setFiles((xs) => [...xs, ...more]);
  };

  return (
    <>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
        className={cn("shrink-0 p-2 dark:bg-[#1a1a1a]", !panel && "max-md:pb-[calc(0.5rem+max(0px,env(safe-area-inset-bottom)-var(--keyboard,0px)))]")}
      >
        {reply ? (
          <div className="mb-2 flex items-center gap-2 border-l-4 border-[#06c755] pl-2">
            <div className="min-w-0 flex-1 text-xs">
              <p className="truncate font-semibold">ตอบกลับ {reply.name}</p>
              <p className="truncate text-muted-foreground">{saidWords(reply.message)}</p>
            </div>
            <Button type="button" variant="ghost" size="icon" onClick={onNoReply} aria-label="ยกเลิกการตอบกลับ">
              <X className="h-4 w-4" />
            </Button>
          </div>
        ) : null}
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
        <input ref={file} type="file" multiple hidden onChange={chosen} />
        <input ref={picture} type="file" accept="image/*" multiple hidden onChange={chosen} />
        <input ref={camera} type="file" accept="image/*" capture="environment" hidden onChange={chosen} />
        <input ref={gif} type="file" accept="image/gif" hidden onChange={chosen} />
        {recording ? (
          <VoiceRecorder
            onDone={(voice) => {
              setRecording(false);
              if (voice) onSend({ files: [voice] });
            }}
          />
        ) : null}
        <div className={cn("flex items-end gap-0.5", recording && "hidden")}>
          {tucked ? (
            <Button type="button" variant="ghost" size="icon" className="md:hidden" onClick={() => setTools(true)} aria-label="แสดงปุ่มแนบ">
              <ChevronRight className="h-5 w-5" />
            </Button>
          ) : null}
          <div className={cn("shrink-0", tucked ? "hidden md:flex" : "flex")}>
            <Button type="button" variant="ghost" size="icon" onClick={() => file.current?.click()} aria-label="แนบไฟล์" title="แนบไฟล์">
              <Plus className="h-6 w-6" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="hidden pointer-coarse:inline-flex"
              onClick={() => camera.current?.click()}
              aria-label="ถ่ายรูป"
              title="ถ่ายรูป"
            >
              <Camera className="h-5.5 w-5.5" />
            </Button>
            <Button type="button" variant="ghost" size="icon" onClick={() => picture.current?.click()} aria-label="ส่งรูป" title="ส่งรูป">
              <ImageIcon className="h-5.5 w-5.5" />
            </Button>
          </div>
          <div className="flex min-w-0 flex-1 items-end rounded-3xl bg-muted dark:bg-[#2c2c2e] focus-within:ring-2 focus-within:ring-ring">
            {/* field-sizing grows it with the text; where a browser lacks that, it scrolls. */}
            <textarea
              ref={box}
              rows={1}
              value={draft}
              maxLength={MAX_BODY}
              onChange={(e) => {
                onDraft(e.target.value);
                setTools(false);
              }}
              onFocus={() => {
                // Under a thumb the keyboard is coming up where the panel is.
                if (window.matchMedia("(pointer: coarse)").matches) setPanel(false);
              }}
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
              className="field-sizing-content max-h-36 min-h-(--control-h) w-full min-w-0 resize-none bg-transparent py-1.5 pl-4 text-sm leading-6 placeholder:text-muted-foreground focus:outline-none pointer-coarse:py-2.5 pointer-coarse:text-base"
            />
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className={cn("rounded-full", panel && "text-primary")}
              aria-expanded={panel}
              aria-label="สติกเกอร์ อิโมจิ และ GIF"
              title="สติกเกอร์ อิโมจิ และ GIF"
              onClick={() => {
                box.current?.blur();
                setPanel((on) => !on);
              }}
            >
              <Smile className="h-5 w-5" />
            </Button>
          </div>
          {ready || !canRecord() ? (
            <Button type="submit" variant="ghost" size="icon" disabled={!ready} aria-label="ส่ง" title="ส่ง" className="text-primary hover:text-primary">
              <SendHorizontal className="h-5 w-5 fill-current" />
            </Button>
          ) : (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label="อัดข้อความเสียง"
              title="อัดข้อความเสียง"
              onClick={() => {
                setPanel(false);
                setRecording(true);
              }}
            >
              <Mic className="h-5.5 w-5.5" />
            </Button>
          )}
        </div>
      </form>
      {panel ? (
        <StickerPanel
          giphyKey={giphyKey}
          onSticker={(sticker) => onSend({ sticker })}
          onEmoji={insert}
          onGif={(id) => onSend({ gif: id })}
          onOwnGif={() => gif.current?.click()}
        />
      ) : null}
    </>
  );
}
