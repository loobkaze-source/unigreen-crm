"use client";

import { useEffect, useState, useTransition } from "react";
import { Bell, BellOff, BellRing, Loader2, Share, SquarePlus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useStoredChoice } from "@/lib/use-stored-choice";
import {
  deletePushSubscription,
  savePushSubscription,
  sendTestPush,
  type PushSubscriptionInput,
} from "@/app/(app)/account/push-actions";

const VAPID_PUBLIC_KEY = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? "";

/** The VAPID public key as the bytes PushManager.subscribe wants. */
function keyBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const pad = "=".repeat((4 - (base64url.length % 4)) % 4);
  const raw = atob((base64url + pad).replace(/-/g, "+").replace(/_/g, "/"));
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

type State =
  | "loading"
  | "unsupported"
  | "ios-install" // iPhone in Safari: push needs the app on the home screen
  | "denied"
  | "off"
  | "on";

function toInput(sub: PushSubscription): PushSubscriptionInput {
  const j = sub.toJSON();
  return { endpoint: j.endpoint ?? sub.endpoint, keys: { p256dh: j.keys?.p256dh ?? "", auth: j.keys?.auth ?? "" } };
}

async function registration() {
  return navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" });
}

/**
 * Which of the banner's states was put away with its ✕. Remembered per state,
 * not as one "never again": waving off the install instructions in Safari must
 * not also hide the offer to turn notifications on once the app is installed.
 */
const DISMISSED = ["none", "off", "denied", "ios-install"] as const;
const YES_NO = ["no", "yes"] as const;

/** The banner's one row, and the gap it leaves when it holds its place. */
const BANNER_ROW = "min-h-[calc(var(--control-h)+0.75rem)]";

/**
 * Turns job and chat notifications on or off for this phone or computer.
 *
 * `compact` is the banner on งานของฉัน and แชท: one row, shown only while notifications
 * are off (or can't be on yet), gone once they are — or once it is dismissed,
 * which this browser remembers. The full card on the account page is always
 * there, and also offers a test and a way to turn them off.
 *
 * The permission prompt only ever comes from a tap — iOS refuses it otherwise,
 * and a prompt on page load is the quickest way to a permanent "no".
 */
export function PushToggle({
  compact = false,
  offer = "เปิดแจ้งเตือนงานใหม่",
}: {
  compact?: boolean;
  /** What the banner offers, in the words of the page it is on. */
  offer?: string;
}) {
  const [state, setState] = useState<State>("loading");
  const [message, setMessage] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [dismissed, setDismissed] = useStoredChoice("push-banner.dismissed", DISMISSED, "none");
  // Whether the banner was on screen the last time this was worked out.
  const [seen, setSeen] = useStoredChoice("push-banner.seen", YES_NO, "no");
  const [showHow, setShowHow] = useState(false);

  const bannerUp =
    compact && (state === "off" || state === "denied" || state === "ios-install") && dismissed !== state;
  useEffect(() => {
    if (!compact || state === "loading") return;
    const next = bannerUp ? "yes" : "no";
    if (seen !== next) setSeen(next);
  }, [compact, state, bannerUp, seen, setSeen]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const supported =
        "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
      const ios = /iPad|iPhone|iPod/.test(navigator.userAgent);
      const standalone =
        window.matchMedia("(display-mode: standalone)").matches ||
        (navigator as Navigator & { standalone?: boolean }).standalone === true;
      let next: State;
      if (!supported || !VAPID_PUBLIC_KEY) next = ios && !standalone ? "ios-install" : "unsupported";
      else if (Notification.permission === "denied") next = "denied";
      else {
        try {
          const reg = await registration();
          const sub = await reg.pushManager.getSubscription();
          if (sub && Notification.permission === "granted") {
            // Re-file it every visit: the row may have gone (a failed send
            // cleans up) or belong to whoever was signed in here before.
            void savePushSubscription(toInput(sub), navigator.userAgent);
            next = "on";
          } else next = "off";
        } catch {
          next = "unsupported";
        }
      }
      if (!cancelled) setState(next);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  function turnOn() {
    setMessage(null);
    startTransition(async () => {
      try {
        const permission = await Notification.requestPermission();
        if (permission !== "granted") {
          setState(permission === "denied" ? "denied" : "off");
          return;
        }
        const reg = await registration();
        await navigator.serviceWorker.ready;
        const sub =
          (await reg.pushManager.getSubscription()) ??
          (await reg.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: keyBytes(VAPID_PUBLIC_KEY),
          }));
        const res = await savePushSubscription(toInput(sub), navigator.userAgent);
        if (!res.ok) return setMessage(res.error);
        setState("on");
        setMessage("เปิดการแจ้งเตือนแล้ว");
      } catch (e) {
        setMessage(e instanceof Error ? e.message : "เปิดการแจ้งเตือนไม่สำเร็จ");
      }
    });
  }

  function turnOff() {
    setMessage(null);
    startTransition(async () => {
      try {
        const reg = await navigator.serviceWorker.getRegistration("/");
        const sub = await reg?.pushManager.getSubscription();
        if (sub) {
          await deletePushSubscription(sub.endpoint);
          await sub.unsubscribe();
        }
        setState("off");
      } catch (e) {
        setMessage(e instanceof Error ? e.message : "ปิดการแจ้งเตือนไม่สำเร็จ");
      }
    });
  }

  function test() {
    setMessage(null);
    startTransition(async () => {
      const res = await sendTestPush();
      setMessage(res.ok ? "ส่งแล้ว — ควรเห็นแจ้งเตือนภายในไม่กี่วินาที" : res.error);
    });
  }

  if (state === "loading") {
    // Finding out takes a moment (the service worker has to answer). Where
    // the banner was up last time, hold its place meanwhile, so the job cards
    // do not drop down under a thumb already on its way to one.
    return compact && seen === "yes" ? (
      <div aria-hidden className="mb-3 border border-transparent">
        <div className={BANNER_ROW} />
      </div>
    ) : null;
  }
  if (compact && !bannerUp) return null;

  const body = (() => {
    switch (state) {
      case "ios-install":
        return (
          <p className="text-sm text-muted-foreground">
            บน iPhone ต้องติดตั้งแอปก่อนจึงจะรับแจ้งเตือนได้: เปิดหน้านี้ใน Safari กด{" "}
            <Share className="inline h-4 w-4 align-text-bottom" aria-label="แชร์" /> แล้วเลือก
            “เพิ่มไปยังหน้าจอโฮม”{" "}
            <SquarePlus className="inline h-4 w-4 align-text-bottom" aria-hidden /> จากนั้นเปิดแอปจากไอคอนบนหน้าจอโฮม
            (iOS 16.4 ขึ้นไป)
          </p>
        );
      case "unsupported":
        return <p className="text-sm text-muted-foreground">เบราว์เซอร์นี้รับการแจ้งเตือนไม่ได้</p>;
      case "denied":
        return (
          <p className="text-sm text-muted-foreground">
            การแจ้งเตือนถูกปิดไว้ในตั้งค่าของเครื่อง — เปิดได้ที่ ตั้งค่า › การแจ้งเตือน ของเบราว์เซอร์หรือแอป
            แล้วกลับมาหน้านี้
          </p>
        );
      case "off":
        return (
          <div className="flex flex-wrap items-center gap-3">
            {/* A line of its own on a phone: beside the button it would be
                squeezed into a four-line column. */}
            <p className="min-w-0 basis-full text-sm text-muted-foreground sm:flex-1 sm:basis-0">
              รับแจ้งเตือนบนเครื่องนี้เมื่อมีข้อความแชทใหม่ ได้รับงานใหม่ หรืองานถูกเลื่อนนัดหรือยกเลิก
            </p>
            <Button onClick={turnOn} disabled={pending} size="lg">
              {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Bell className="h-4 w-4" />}
              เปิดการแจ้งเตือน
            </Button>
          </div>
        );
      case "on":
        return (
          <div className="flex flex-wrap items-center gap-3">
            <p className="min-w-0 basis-full text-sm text-muted-foreground sm:flex-1 sm:basis-0">
              เครื่องนี้จะได้รับแจ้งเตือนข้อความแชท งานใหม่ การเลื่อนนัด และการยกเลิกงาน
            </p>
            <Button variant="secondary" onClick={test} disabled={pending}>
              {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <BellRing className="h-4 w-4" />}
              ทดสอบ
            </Button>
            <Button variant="ghost" onClick={turnOff} disabled={pending}>
              <BellOff className="h-4 w-4" />
              ปิด
            </Button>
          </div>
        );
    }
  })();

  if (compact && state !== "on" && state !== "unsupported") {
    // Turning on is one tap. The two states that cannot be fixed from here
    // keep their instructions folded away: they are a paragraph each, and this
    // sits above the job list on every visit.
    const fixable = state === "off";
    return (
      <div className="mb-3 rounded-lg border border-border bg-card shadow-sm">
        <div className={`flex items-center gap-2 py-1.5 pl-3 pr-1.5 ${BANNER_ROW}`}>
          <Bell className="h-4 w-4 shrink-0 text-primary" aria-hidden />
          <span className="min-w-0 flex-1 text-sm font-medium leading-snug">
            {fixable
              ? offer
              : state === "denied"
                ? "การแจ้งเตือนถูกปิดอยู่"
                : "ติดตั้งแอปเพื่อรับแจ้งเตือน"}
          </span>
          {fixable ? (
            <Button onClick={turnOn} disabled={pending}>
              {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              เปิด
            </Button>
          ) : (
            <Button variant="secondary" onClick={() => setShowHow((v) => !v)} aria-expanded={showHow}>
              {state === "denied" ? "วิธีเปิด" : "วิธีติดตั้ง"}
            </Button>
          )}
          <button
            type="button"
            onClick={() => setDismissed(state)}
            aria-label="ซ่อนแถบแจ้งเตือนนี้"
            title="ซ่อน"
            className="inline-flex h-(--control-h) w-(--control-h) shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground active:bg-muted/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        {!fixable && showHow ? <div className="border-t border-border px-3 py-2.5">{body}</div> : null}
        {message ? (
          <p role="status" className="border-t border-border px-3 py-2 text-sm">
            {message}
          </p>
        ) : null}
      </div>
    );
  }

  return (
    <div className="rounded-lg border border-border bg-card p-4 shadow-sm">
      <div className="mb-2 flex items-center gap-2 text-sm font-semibold">
        <Bell className="h-4 w-4 text-primary" aria-hidden />
        การแจ้งเตือนบนมือถือ
        {state === "on" && <span className="text-xs font-normal text-success">· เปิดอยู่</span>}
      </div>
      {body}
      {message && (
        <p role="status" className="mt-2 text-sm">
          {message}
        </p>
      )}
    </div>
  );
}
