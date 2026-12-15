"use client";

import { useActionState } from "react";
import Link from "next/link";
import { signup, type AuthState } from "../actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export function SignupForm() {
  const [state, formAction, pending] = useActionState<AuthState, FormData>(
    signup,
    {}
  );

  return (
    <div>
      <h1 className="text-2xl font-bold tracking-tight">สร้างบัญชีของคุณ</h1>
      <p className="mt-1 text-sm text-muted-foreground">
        การสมัครใช้ได้เฉพาะอีเมลที่ได้รับคำเชิญจากผู้ดูแลระบบ
      </p>

      <form action={formAction} className="mt-6 space-y-4">
        {state.error ? (
          <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">
            {state.error}
          </p>
        ) : null}
        {state.message ? (
          <p role="status" className="rounded-md bg-green-50 px-3 py-2 text-sm text-green-700">
            {state.message}
          </p>
        ) : null}

        <div>
          <Label htmlFor="fullName">ชื่อ-นามสกุล</Label>
          <Input
            id="fullName"
            name="fullName"
            placeholder="สมชาย ใจดี"
            autoComplete="name"
            autoCapitalize="words"
            enterKeyHint="next"
          />
        </div>
        <div>
          <Label htmlFor="email">อีเมล</Label>
          <Input
            id="email"
            name="email"
            type="email"
            inputMode="email"
            placeholder="you@company.com"
            autoComplete="email"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="next"
            required
          />
        </div>
        <div>
          <Label htmlFor="password">รหัสผ่าน</Label>
          <Input
            id="password"
            name="password"
            type="password"
            placeholder="อย่างน้อย 6 ตัวอักษร"
            autoComplete="new-password"
            enterKeyHint="go"
            required
          />
        </div>

        <Button type="submit" size="lg" className="w-full" disabled={pending}>
          {pending ? "กำลังสร้างบัญชี…" : "สร้างบัญชี"}
        </Button>
      </form>

      <p className="mt-6 text-center text-sm text-muted-foreground">
        มีบัญชีอยู่แล้ว?{" "}
        {/* One short word in a sentence: the ::after is the target a thumb
            gets, without the line growing. */}
        <Link
          href="/login"
          className="relative rounded-sm font-medium text-primary after:absolute after:-inset-x-2 after:-inset-y-3 hover:underline active:opacity-70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          เข้าสู่ระบบ
        </Link>
      </p>
    </div>
  );
}
