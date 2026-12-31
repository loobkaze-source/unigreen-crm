"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import { formatDistanceStrict } from "date-fns";
import { th } from "date-fns/locale";
import { Bell, CheckCheck } from "lucide-react";
import { cn } from "@/lib/utils";
import { createClient } from "@/lib/supabase/client";
import { useNow } from "@/lib/use-now";
import { fmtDateTime } from "@/lib/format";

type Notice = {
  id: string;
  title: string;
  body: string;
  url: string;
  urgent: boolean;
  read_at: string | null;
  created_at: string;
};

/** How many the list keeps; older ones are still in the table, just not shown. */
const SHOWN = 30;

/**
 * The bell: what the app has told this user (src/lib/push.ts keeps every
 * notice in `notifications`), newest first, with a count of the unread.
 * It updates as notices arrive (Supabase realtime), and again whenever the
 * tab comes back to the front, in case the connection slept meanwhile.
 */
export function NotificationBell({
  className,
  iconClassName = "h-5 w-5",
}: {
  className?: string;
  iconClassName?: string;
}) {
  const [items, setItems] = useState<Notice[]>([]);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const [supabase] = useState(createClient);
  // The bell stands in both top bars, and the two share one client: with one
  // channel name between them, only the first would ever be live.
  const bell = useId();
  const now = useNow();

  const load = useCallback(async () => {
    const { data } = await supabase
      .from("notifications")
      .select("id, title, body, url, urgent, read_at, created_at")
      .order("created_at", { ascending: false })
      .limit(SHOWN);
    if (data) setItems(data as Notice[]);
  }, [supabase]);

  useEffect(() => {
    let channel: ReturnType<typeof supabase.channel> | null = null;
    let gone = false;
    (async () => {
      const { data } = await supabase.auth.getSession();
      const uid = data.session?.user.id;
      if (!uid || gone) return;
      await load();
      channel = supabase
        .channel(`notifications:${uid}:${bell}`)
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "notifications", filter: `user_id=eq.${uid}` },
          () => void load()
        )
        .subscribe();
    })();
    const onVisible = () => {
      if (document.visibilityState === "visible") void load();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      gone = true;
      document.removeEventListener("visibilitychange", onVisible);
      if (channel) void supabase.removeChannel(channel);
    };
  }, [supabase, load, bell]);

  useEffect(() => {
    if (!open) return;
    function onDown(ev: PointerEvent) {
      if (ref.current && !ref.current.contains(ev.target as Node)) setOpen(false);
    }
    function onKey(ev: KeyboardEvent) {
      if (ev.key !== "Escape") return;
      setOpen(false);
      buttonRef.current?.focus({ preventScroll: true });
    }
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const unread = items.filter((n) => !n.read_at).length;

  async function markRead(ids: string[]) {
    if (!ids.length) return;
    const at = new Date().toISOString();
    setItems((xs) => xs.map((n) => (ids.includes(n.id) ? { ...n, read_at: at } : n)));
    await supabase.from("notifications").update({ read_at: at }).in("id", ids);
  }

  const ago = (iso: string) =>
    now === null ? fmtDateTime(iso) : `${formatDistanceStrict(new Date(iso), now, { locale: th })}ที่แล้ว`;

  return (
    <div ref={ref} className="relative">
      <button
        ref={buttonRef}
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-label={unread ? `การแจ้งเตือน ยังไม่อ่าน ${unread} รายการ` : "การแจ้งเตือน"}
        title="การแจ้งเตือน"
        className={cn("relative", className)}
      >
        <Bell className={iconClassName} />
        {unread ? (
          <span className="absolute right-1 top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[10px] font-semibold leading-none text-white tabular-nums">
            {unread > 9 ? "9+" : unread}
          </span>
        ) : null}
      </button>

      {open ? (
        <div className="absolute right-0 top-full z-50 mt-1 flex max-h-[min(32rem,75vh)] w-[min(24rem,calc(100vw-1.5rem))] flex-col overflow-hidden rounded-lg border border-border bg-card shadow-lg">
          <div className="flex items-center justify-between border-b border-border px-4 py-2.5">
            <span className="text-sm font-semibold">การแจ้งเตือน</span>
            {unread ? (
              <button
                type="button"
                onClick={() => void markRead(items.filter((n) => !n.read_at).map((n) => n.id))}
                className="-mr-2 inline-flex items-center gap-1 rounded px-2 py-1 text-xs text-primary hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <CheckCheck className="h-3.5 w-3.5" /> อ่านทั้งหมด
              </button>
            ) : null}
          </div>
          {items.length === 0 ? (
            <p className="px-4 py-8 text-center text-sm text-muted-foreground">ยังไม่มีการแจ้งเตือน</p>
          ) : (
            <ul className="min-h-0 flex-1 divide-y divide-border overflow-y-auto overscroll-contain">
              {items.map((n) => (
                <li key={n.id}>
                  <Link
                    href={n.url}
                    onClick={() => {
                      setOpen(false);
                      if (!n.read_at) void markRead([n.id]);
                    }}
                    className={cn(
                      "flex gap-3 px-4 py-3 hover:bg-muted/60 focus-visible:bg-muted focus-visible:outline-none",
                      !n.read_at && "bg-primary/5"
                    )}
                  >
                    <span
                      aria-hidden
                      className={cn(
                        "mt-1.5 h-2 w-2 shrink-0 rounded-full",
                        n.read_at ? "bg-transparent" : n.urgent ? "bg-destructive" : "bg-primary"
                      )}
                    />
                    <span className="min-w-0 flex-1">
                      <span className={cn("block text-sm", !n.read_at ? "font-semibold" : "text-foreground/80")}>
                        {n.title}
                      </span>
                      {n.body ? (
                        <span className="mt-0.5 line-clamp-3 block whitespace-pre-line text-xs text-muted-foreground">
                          {n.body}
                        </span>
                      ) : null}
                      <span className="mt-1 block text-[11px] text-muted-foreground">{ago(n.created_at)}</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : null}
    </div>
  );
}
