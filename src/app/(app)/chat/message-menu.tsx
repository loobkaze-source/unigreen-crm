"use client";

import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { Copy, Reply, Trash2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { GONE, REACTIONS, type ChatMessage, type ChatPerson } from "@/lib/chat";

const WIDTH = 288;

/** What can be done with one message, opened where it was pressed. */
export function MessageMenu({
  message: m,
  at,
  me,
  people,
  onReact,
  onReply,
  onUnsend,
  onClose,
}: {
  message: ChatMessage;
  /** `touch`: opened by a finger that is still down. */
  at: { x: number; y: number; touch?: boolean };
  me: string;
  people: Map<string, ChatPerson>;
  onReact: (emoji: string) => void;
  onReply: () => void;
  onUnsend: () => void;
  onClose: () => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  // Lifting that finger must not choose what has come up under it.
  const waiting = useRef(!!at.touch);
  const given = (m.chat_reactions ?? []).filter((r) => r.emoji);
  const mine = given.find((r) => r.user_id === me)?.emoji;

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    box.current?.focus({ preventScroll: true });
    return () => {
      // Unless what was chosen has put the cursor elsewhere (ตอบกลับ).
      if (document.activeElement === document.body) before?.focus?.({ preventScroll: true });
    };
  }, []);

  // Placed by its full height once drawn, so it never hangs off the screen.
  const place = (el: HTMLDivElement | null) => {
    box.current = el;
    if (!el) return;
    el.style.left = `${Math.max(8, Math.min(at.x - WIDTH / 2, window.innerWidth - WIDTH - 8))}px`;
    el.style.top = `${Math.max(8, Math.min(at.y + 8, window.innerHeight - el.offsetHeight - 8))}px`;
  };

  const items = [
    { icon: Reply, text: "ตอบกลับ", run: onReply },
    ...(m.body ? [{ icon: Copy, text: "คัดลอก", run: () => void navigator.clipboard?.writeText(m.body) }] : []),
    ...(m.sender_id === me ? [{ icon: Trash2, text: "ลบข้อความ", run: onUnsend, danger: true }] : []),
  ] as { icon: typeof Reply; text: string; run: () => void; danger?: boolean }[];

  return createPortal(
    <div
      className="fixed inset-0 z-50 bg-black/20"
      onPointerDownCapture={() => {
        waiting.current = false;
      }}
      onClickCapture={(e) => {
        if (waiting.current) e.stopPropagation();
        waiting.current = false;
      }}
      onClick={onClose}
      // Not a reason to close: Android reports the very press that opened this.
      onContextMenu={(e) => e.preventDefault()}
    >
      <div
        ref={place}
        role="dialog"
        aria-modal="true"
        aria-label="ตัวเลือกข้อความ"
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key === "Escape") onClose();
          if (e.key !== "Tab") return;
          const all = [...e.currentTarget.querySelectorAll("button")];
          const edge = e.shiftKey ? all[0] : all.at(-1);
          if (document.activeElement !== edge && document.activeElement !== e.currentTarget) return;
          e.preventDefault();
          (e.shiftKey ? all.at(-1) : all[0])?.focus();
        }}
        style={{ width: WIDTH }}
        className="absolute select-none overflow-hidden rounded-xl border border-border bg-card shadow-xl outline-none"
      >
        <div className="flex justify-between border-b border-border p-2">
          {REACTIONS.map((emoji) => (
            <button
              key={emoji}
              type="button"
              aria-pressed={mine === emoji}
              aria-label={`แสดงความรู้สึก ${emoji}`}
              onClick={() => {
                onReact(mine === emoji ? "" : emoji);
                onClose();
              }}
              className={cn(
                "flex h-11 w-11 items-center justify-center rounded-full text-2xl hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                mine === emoji && "bg-accent"
              )}
            >
              {emoji}
            </button>
          ))}
        </div>
        {items.map(({ icon: Icon, text, run, danger }) => (
          <button
            key={text}
            type="button"
            onClick={() => {
              onClose();
              run();
            }}
            className={cn(
              "flex h-11 w-full items-center gap-3 px-4 text-left text-sm hover:bg-muted focus-visible:bg-muted focus-visible:outline-none",
              danger && "text-destructive"
            )}
          >
            <Icon className="h-4.5 w-4.5" /> {text}
          </button>
        ))}
        {given.length ? (
          <ul className="max-h-32 overflow-y-auto border-t border-border px-4 py-2 text-xs text-muted-foreground">
            {given.map((r) => (
              <li key={r.user_id} className="flex items-center gap-2 py-0.5">
                <span className="text-base">{r.emoji}</span>
                <span className="truncate">{people.get(r.user_id)?.name ?? GONE}</span>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </div>,
    document.body
  );
}
