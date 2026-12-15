import { redirect } from "next/navigation";
import Image from "next/image";
import { Database } from "lucide-react";
import { isSupabaseConfigured } from "@/lib/supabase/env";

export default function SetupPage() {
  if (isSupabaseConfigured()) redirect("/dashboard");

  return (
    // Outside the app shell and drawn edge to edge (viewport-fit=cover), so
    // the padding here is what clears the notch and the home indicator; dvh
    // where there is one, as 100vh overshoots a phone's visible screen.
    <div className="mx-auto flex min-h-screen max-w-2xl flex-col justify-center pt-[max(3rem,env(safe-area-inset-top))] pr-[max(1.5rem,env(safe-area-inset-right))] pb-[max(3rem,env(safe-area-inset-bottom))] pl-[max(1.5rem,env(safe-area-inset-left))] supports-[height:100dvh]:min-h-dvh">
      <div className="mb-6">
        {/* The wordmark is dark ink on light, or light on dark: one of each. */}
        <Image
          src="/brand/logo-light.png"
          alt="Unicloud"
          width={150}
          height={47}
          priority
          className="dark:hidden"
        />
        <Image
          src="/brand/logo-dark.png"
          alt="Unicloud"
          width={150}
          height={47}
          priority
          className="hidden dark:block"
        />
      </div>

      <div className="rounded-xl border border-border bg-card p-6 shadow-sm sm:p-8">
        <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-accent">
          <Database className="h-6 w-6 text-primary" />
        </div>
        <h1 className="break-words text-xl font-bold tracking-tight">
          เชื่อมต่อโปรเจกต์ Supabase ของคุณ
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          เพิ่มข้อมูลการเชื่อมต่อ Supabase เพื่อเริ่มใช้งาน CRM โดยใส่ค่าไว้ในไฟล์{" "}
          <code className="rounded bg-muted px-1 py-0.5 text-xs">.env.local</code>{" "}
          ที่โฟลเดอร์หลักของโปรเจกต์
        </p>

        <ol className="mt-6 space-y-4 text-sm">
          <li className="flex gap-3">
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-semibold text-primary-foreground">
              1
            </span>
            <span className="min-w-0 break-words">
              สร้างโปรเจกต์ที่{" "}
              <a
                href="https://supabase.com/dashboard"
                target="_blank"
                rel="noreferrer"
                className="relative rounded-sm font-medium text-primary after:absolute after:-inset-x-2 after:-inset-y-3 hover:underline active:opacity-70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                supabase.com
              </a>
            </span>
          </li>
          <li className="flex gap-3">
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-semibold text-primary-foreground">
              2
            </span>
            <span className="min-w-0 break-words">
              ที่ <strong>Project Settings → API</strong> คัดลอก Project URL,
              anon key และ service_role key ไปใส่ในไฟล์{" "}
              <code className="rounded bg-muted px-1 py-0.5 text-xs">
                .env.local
              </code>
            </span>
          </li>
          <li className="flex gap-3">
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-semibold text-primary-foreground">
              3
            </span>
            <span className="min-w-0 break-words">
              เปิด <strong>SQL Editor</strong> แล้วรันโค้ดทั้งหมดในไฟล์{" "}
              <code className="rounded bg-muted px-1 py-0.5 text-xs [overflow-wrap:anywhere]">
                supabase/migrations/0001_init.sql
              </code>
            </span>
          </li>
          <li className="flex gap-3">
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-semibold text-primary-foreground">
              4
            </span>
            <span className="min-w-0 break-words">
              รีสตาร์ตเซิร์ฟเวอร์ (
              <code className="rounded bg-muted px-1 py-0.5 text-xs">
                npm run dev
              </code>
              ) แล้วรีเฟรชหน้านี้
            </span>
          </li>
        </ol>
      </div>
    </div>
  );
}
