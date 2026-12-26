"use client";

import { useActionState } from "react";
import Image from "next/image";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { enterTv, type TvLoginState } from "./actions";

export function TvLogin({ withPassword }: { withPassword: boolean }) {
  const [state, action, pending] = useActionState<TvLoginState, FormData>(enterTv, {});
  return (
    <div className="dark flex min-h-dvh items-center justify-center bg-background p-6 text-foreground">
      <div className="w-full max-w-md rounded-2xl border border-border bg-card p-8">
        <Image src="/brand/logo-dark.png" alt="Unicloud" width={192} height={60} priority />
        <h1 className="mt-6 text-2xl font-bold">จอ TV งานบริการ</h1>
        {withPassword ? (
          <form action={action} className="mt-6 space-y-4">
            {state.error ? (
              <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">
                {state.error}
              </p>
            ) : null}
            <div>
              <Label htmlFor="password">รหัสผ่านของจอ</Label>
              <Input id="password" name="password" type="password" autoComplete="current-password" autoFocus required />
            </div>
            <Button type="submit" size="lg" className="w-full" disabled={pending}>
              {pending ? "กำลังเปิด…" : "เปิดจอ"}
            </Button>
          </form>
        ) : (
          <p className="mt-3 text-muted-foreground">ยังไม่ได้ตั้งรหัสผ่านของจอ เข้าได้ด้วยบัญชี CRM เท่านั้น</p>
        )}
        <Link href="/login?redirectTo=/tv" className="mt-6 inline-block text-sm font-medium text-primary hover:underline">
          เข้าด้วยบัญชี CRM
        </Link>
      </div>
    </div>
  );
}
