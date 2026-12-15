"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Image from "next/image";
import { KeyRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { forceSetPassword } from "./actions";

export function SetPasswordForm({ email }: { email: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (next !== confirm) return setError("รหัสผ่านใหม่และการยืนยันไม่ตรงกัน");
    if (next.length < 6) return setError("รหัสผ่านต้องมีอย่างน้อย 6 ตัวอักษร");
    start(async () => {
      const res = await forceSetPassword(next);
      if (!res.ok) return setError(res.error);
      router.push("/dashboard");
      router.refresh();
    });
  }

  return (
    // This page stands outside the app shell, edge to edge (viewport-fit=cover):
    // its own padding is what keeps the card clear of the notch and the home
    // indicator. dvh where there is one — 100vh is taller than the screen a
    // phone actually shows.
    <div className="flex min-h-screen items-center justify-center bg-background pt-[max(1.5rem,env(safe-area-inset-top))] pr-[max(1.5rem,env(safe-area-inset-right))] pb-[max(1.5rem,env(safe-area-inset-bottom))] pl-[max(1.5rem,env(safe-area-inset-left))] supports-[height:100dvh]:min-h-dvh">
      <div className="w-full max-w-sm rounded-xl border border-border bg-card p-6 shadow-sm sm:p-8">
        {/* The wordmark is dark ink on light, or light on dark: one of each. */}
        <Image
          src="/brand/logo-light.png"
          alt="Unicloud"
          width={140}
          height={44}
          priority
          className="mb-6 dark:hidden"
        />
        <Image
          src="/brand/logo-dark.png"
          alt="Unicloud"
          width={140}
          height={44}
          priority
          className="mb-6 hidden dark:block"
        />
        <h1 className="mb-1 flex items-center gap-2 text-lg font-bold">
          <KeyRound className="h-5 w-5 shrink-0 text-primary" /> ตั้งรหัสผ่านใหม่
        </h1>
        <p className="mb-5 break-words text-sm text-muted-foreground">
          ยินดีต้อนรับ {email} — เพื่อความปลอดภัย กรุณาตั้งรหัสผ่านของคุณเองก่อนเริ่มใช้งาน
        </p>

        <form onSubmit={submit} className="space-y-4">
          {error ? (
            <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">
              {error}
            </p>
          ) : null}
          <div>
            <Label htmlFor="next">รหัสผ่านใหม่</Label>
            <Input
              id="next"
              type="password"
              autoComplete="new-password"
              placeholder="อย่างน้อย 6 ตัวอักษร"
              value={next}
              onChange={(e) => setNext(e.target.value)}
              enterKeyHint="next"
              required
              autoFocus
            />
          </div>
          <div>
            <Label htmlFor="confirm">ยืนยันรหัสผ่านใหม่</Label>
            <Input
              id="confirm"
              type="password"
              autoComplete="new-password"
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              enterKeyHint="go"
              required
            />
          </div>
          <Button type="submit" size="lg" className="w-full" disabled={pending}>
            {pending ? "กำลังบันทึก…" : "บันทึกและเข้าใช้งาน"}
          </Button>
        </form>

        <form action="/auth/signout" method="post" className="mt-2 text-center">
          <button
            type="submit"
            className="inline-flex min-h-(--control-h) items-center rounded-md px-3 text-xs text-muted-foreground transition-colors hover:text-foreground active:bg-muted/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            ออกจากระบบ
          </button>
        </form>
      </div>
    </div>
  );
}
