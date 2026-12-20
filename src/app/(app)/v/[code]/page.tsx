import Link from "next/link";
import { CircleAlert, CircleCheck, SearchX } from "lucide-react";
import { row } from "@/lib/data";
import type { PhotoStamp } from "@/lib/database.types";
import { fmtDateTimeSec } from "@/lib/format";
import { distanceM } from "@/lib/geo";
import { requireFullAccess } from "@/lib/page-access";
import { normalizeCode, showCode } from "@/lib/photo-code";
import { PageHeader } from "@/components/app/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PhotoCheck } from "./photo-check";

/** Past these, the page points it out; whether it matters is for a person. */
const FAR_M = 500;
const VAGUE_M = 100;
const CLOCK_OFF_MS = 5 * 60_000;

const metres = (m: number) =>
  m >= 1000 ? `${(m / 1000).toFixed(1)} กม.` : `${Math.round(m)} ม.`;

/**
 * Where the QR on a stamped photo leads: what was recorded when it was taken,
 * to hold against what the photo says, and a check of the picture itself
 * against its fingerprint; the photo is not kept. Staff only —
 * the middleware brings whoever scanned it back here after signing in.
 */
export default async function VerifyPhotoPage({
  params,
}: {
  params: Promise<{ code: string }>;
}) {
  const { supabase, org } = await requireFullAccess();
  const { code: raw } = await params;
  const code = normalizeCode(raw);
  const stamp = code
    ? row<PhotoStamp>(
        await supabase
          .from("photo_stamps")
          .select("*")
          .eq("org_id", org.id)
          .eq("code", code)
          .maybeSingle()
      )
    : null;

  if (!stamp) {
    return (
      <div>
        <PageHeader title="ตรวจสอบรูปถ่าย" />
        <EmptyState
          icon={SearchX}
          title="ไม่พบรหัสนี้ในระบบ"
          description="รูปที่ถ่ายจากกล้องในแอปมีรหัสอยู่ในระบบทุกรูป ตรวจรหัสใต้ QR อีกครั้ง ถ้าตรงแล้วยังไม่พบ รูปนี้ไม่ได้มาจากแอป"
          action={
            <Link href="/v" className="text-sm font-medium text-primary hover:underline">
              พิมพ์รหัสเอง
            </Link>
          }
        />
      </div>
    );
  }

  const here = stamp.lat !== null && stamp.lng !== null ? { lat: stamp.lat, lng: stamp.lng } : null;
  const site =
    stamp.site_lat !== null && stamp.site_lng !== null
      ? { lat: stamp.site_lat, lng: stamp.site_lng }
      : null;
  const away = here && site ? distanceM(here, site) : null;
  const clockOff = stamp.device_at
    ? Math.abs(new Date(stamp.device_at).getTime() - new Date(stamp.taken_at).getTime())
    : 0;

  const flags: string[] = [];
  if (!here) flags.push("ไม่มีพิกัด GPS");
  else if (stamp.accuracy_m !== null && stamp.accuracy_m > VAGUE_M)
    flags.push(`พิกัดคลาดเคลื่อนได้ถึง ${metres(stamp.accuracy_m)}`);
  if (away !== null && away > FAR_M) flags.push(`ถ่ายห่างจากพิกัดไซต์ ${metres(away)}`);
  if (clockOff > CLOCK_OFF_MS)
    flags.push(`นาฬิกามือถือต่างจากเซิร์ฟเวอร์ ${Math.round(clockOff / 60_000)} นาที`);

  const facts: [string, React.ReactNode][] = [
    ["เวลาถ่าย (เซิร์ฟเวอร์)", fmtDateTimeSec(stamp.taken_at)],
    ["เวลาในมือถือ", fmtDateTimeSec(stamp.device_at) || "—"],
    ["ถ่ายโดย", stamp.taken_by_name],
    [
      "ใบงาน",
      stamp.work_order_id ? (
        <Link
          key="job"
          href={`/work-orders/${stamp.work_order_id}`}
          className="text-primary hover:underline"
        >
          {stamp.job_code}
        </Link>
      ) : (
        `${stamp.job_code} (ใบงานถูกลบแล้ว)`
      ),
    ],
    ["สถานที่", stamp.site_name ?? "—"],
    [
      "พิกัด",
      here ? (
        <a
          key="map"
          href={`https://www.google.com/maps?q=${here.lat},${here.lng}`}
          target="_blank"
          rel="noreferrer"
          className="text-primary hover:underline"
        >
          {here.lat.toFixed(6)}, {here.lng.toFixed(6)}
          {stamp.accuracy_m !== null ? ` (±${metres(stamp.accuracy_m)})` : ""}
        </a>
      ) : (
        "ไม่มี"
      ),
    ],
    ["ห่างจากไซต์", away !== null ? metres(away) : "ไม่ทราบ (ไม่มีพิกัดให้เทียบ)"],
  ];

  return (
    <div>
      <PageHeader title="ตรวจสอบรูปถ่าย" subtitle={`รหัส ${showCode(stamp.code)}`} />
      <div className="max-w-2xl space-y-4">
        <Card>
          <CardContent className="space-y-2 pt-5">
            {flags.length ? (
              flags.map((f) => (
                <p
                  key={f}
                  className="flex gap-2 text-sm font-medium text-amber-700 dark:text-amber-400"
                >
                  <CircleAlert className="mt-0.5 h-4 w-4 shrink-0" /> {f}
                </p>
              ))
            ) : (
              <p className="flex gap-2 text-sm font-medium text-emerald-700 dark:text-emerald-400">
                <CircleCheck className="mt-0.5 h-4 w-4 shrink-0" />
                พบรหัสนี้ในระบบ และไม่มีจุดผิดสังเกต
              </p>
            )}
            <p className="text-sm text-muted-foreground">
              เทียบข้อมูลด้านล่างกับที่พิมพ์บนรูป ต้องตรงกันทุกบรรทัด แล้วตรวจไฟล์รูปว่าถูกตัดแต่งหรือไม่
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-5">
            <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 text-sm">
              {facts.map(([label, value]) => (
                <div key={label} className="contents">
                  <dt className="text-muted-foreground">{label}</dt>
                  <dd className="break-words font-medium">{value}</dd>
                </div>
              ))}
            </dl>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-5">
            <PhotoCheck
              picture={{ w: stamp.photo_w, h: stamp.photo_h, cells: stamp.cells }}
              sha256={stamp.sha256}
            />
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
