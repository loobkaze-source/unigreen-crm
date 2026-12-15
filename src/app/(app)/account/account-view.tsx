"use client";

import { useState, useTransition } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { Check, KeyRound, ShieldCheck, Smile } from "lucide-react";
import { PageHeader } from "@/components/app/page-header";
import { PushToggle } from "@/components/app/push-toggle";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { AVATARS } from "@/lib/avatars";
import { cn } from "@/lib/utils";
import { changePassword, saveAvatar } from "./actions";

export function AccountView({
  name,
  email,
  appRole,
  avatarUrl,
}: {
  name: string;
  email: string;
  appRole: string;
  avatarUrl: string | null;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [avatar, setAvatar] = useState(avatarUrl);
  const [avatarError, setAvatarError] = useState<string | null>(null);

  /** Optimistic: the face changes under the finger, then the server catches up. */
  function pickAvatar(url: string | null) {
    const previous = avatar;
    setAvatar(url);
    setAvatarError(null);
    startTransition(async () => {
      const res = await saveAvatar(url);
      if (!res.ok) {
        setAvatar(previous);
        return setAvatarError(res.error);
      }
      router.refresh();
    });
  }
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setDone(false);
    if (next !== confirm) return setError("รหัสผ่านใหม่และการยืนยันไม่ตรงกัน");
    if (next.length < 6) return setError("รหัสผ่านใหม่ต้องมีอย่างน้อย 6 ตัวอักษร");
    startTransition(async () => {
      const res = await changePassword({
        currentPassword: current,
        newPassword: next,
      });
      if (!res.ok) return setError(res.error);
      setCurrent("");
      setNext("");
      setConfirm("");
      setDone(true);
    });
  }

  return (
    <div className="max-w-2xl space-y-6">
      <PageHeader title="บัญชีของฉัน" subtitle="ข้อมูลผู้ใช้และรหัสผ่าน" />

      <PushToggle />

      {/* Profile card */}
      <div className="flex items-center gap-4 rounded-lg border border-border bg-card p-4 shadow-sm sm:p-5">
        <Avatar name={name || email} src={avatar} className="h-14 w-14 text-base" />
        <div className="min-w-0">
          <div className="break-words text-lg font-semibold">{name}</div>
          <div className="truncate text-sm text-muted-foreground">{email}</div>
          <div className="mt-2 flex flex-wrap gap-2">
            <Badge tone="primary" className="max-w-full whitespace-normal">
              {appRole}
            </Badge>
          </div>
        </div>
      </div>

      {/* Pick a face. Sixty of them, so the grid is the whole control — a
          dropdown of thumbnails would be worse in every way. */}
      <div className="rounded-lg border border-border bg-card p-4 shadow-sm sm:p-5">
        <h2 className="mb-1 flex items-center gap-2 text-sm font-semibold">
          <Smile className="h-4 w-4 text-primary" /> รูปประจำตัว
        </h2>
        <p className="mb-4 text-xs text-muted-foreground">
          เลือกรูปที่อยากใช้ — บันทึกให้ทันทีที่กด
        </p>

        {/* Six across is the most that still leaves each face about a thumb
            wide (43px) on the narrowest phone. */}
        <div className="grid grid-cols-6 gap-2 sm:grid-cols-10">
          <button
            type="button"
            onClick={() => pickAvatar(null)}
            disabled={pending}
            title="ใช้อักษรย่อ"
            aria-label="ใช้อักษรย่อ"
            aria-pressed={avatar === null}
            className={cn(
              "flex aspect-square items-center justify-center rounded-full border text-xs font-semibold text-muted-foreground transition active:opacity-80",
              "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card",
              avatar === null
                ? "border-primary ring-2 ring-primary"
                : "border-dashed border-border hover:bg-muted"
            )}
          >
            ย่อ
          </button>
          {AVATARS.map((url, i) => (
            <button
              key={url}
              type="button"
              onClick={() => pickAvatar(url)}
              disabled={pending}
              aria-label={`รูปที่ ${i + 1}`}
              aria-pressed={url === avatar}
              className={cn(
                "relative aspect-square overflow-hidden rounded-full ring-2 transition active:opacity-80",
                "focus-visible:outline-none focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card",
                url === avatar ? "ring-primary" : "ring-transparent hover:ring-border"
              )}
            >
              <Image src={url} alt="" fill sizes="64px" className="object-cover" />
              {url === avatar ? (
                <span className="absolute inset-0 flex items-center justify-center bg-primary/25">
                  <Check className="h-5 w-5 text-white drop-shadow" />
                </span>
              ) : null}
            </button>
          ))}
        </div>
        {avatarError ? (
          <p role="alert" className="mt-3 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">
            {avatarError}
          </p>
        ) : null}
      </div>

      {/* Change password */}
      <div className="rounded-lg border border-border bg-card p-4 shadow-sm sm:p-5">
        <h2 className="mb-4 flex items-center gap-2 text-sm font-semibold">
          <KeyRound className="h-4 w-4 text-primary" />
          เปลี่ยนรหัสผ่าน
        </h2>

        <form onSubmit={submit} className="space-y-4">
          <div>
            <Label htmlFor="current">รหัสผ่านปัจจุบัน</Label>
            <Input
              id="current"
              type="password"
              autoComplete="current-password"
              value={current}
              onChange={(e) => setCurrent(e.target.value)}
              required
            />
          </div>
          <div>
            <Label htmlFor="next">รหัสผ่านใหม่</Label>
            <Input
              id="next"
              type="password"
              autoComplete="new-password"
              value={next}
              onChange={(e) => setNext(e.target.value)}
              placeholder="อย่างน้อย 6 ตัวอักษร"
              required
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
              required
            />
          </div>

          {/* The outcome is said beside the button that caused it — at the
              top of the form it was above the fold on a phone. */}
          {error ? (
            <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">
              {error}
            </p>
          ) : null}
          {done ? (
            <p
              role="status"
              className="flex items-center gap-2 rounded-md bg-green-50 px-3 py-2 text-sm text-green-700"
            >
              <ShieldCheck className="h-4 w-4 shrink-0" /> เปลี่ยนรหัสผ่านเรียบร้อยแล้ว
            </p>
          ) : null}
          <div className="flex justify-end">
            <Button type="submit" disabled={pending} className="w-full sm:w-auto">
              {pending ? "กำลังบันทึก…" : "บันทึกรหัสผ่านใหม่"}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
