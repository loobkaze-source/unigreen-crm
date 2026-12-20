import { redirect } from "next/navigation";
import { requireFullAccess } from "@/lib/page-access";
import { normalizeCode } from "@/lib/photo-code";
import { PageHeader } from "@/components/app/page-header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

/** ตรวจสอบรูปถ่าย by typing the code, for a print whose QR won't scan. */
export default async function VerifyPage({
  searchParams,
}: {
  searchParams: Promise<{ code?: string }>;
}) {
  await requireFullAccess();
  const { code: typed } = await searchParams;
  const code = typed ? normalizeCode(typed) : null;
  if (code) redirect(`/v/${code}`);

  return (
    <div className="max-w-md">
      <PageHeader
        title="ตรวจสอบรูปถ่าย"
        subtitle="สแกน QR บนรูปด้วยกล้องมือถือ หรือพิมพ์รหัสใต้ QR"
      />
      <form action="/v" className="flex gap-2">
        <Input
          name="code"
          defaultValue={typed}
          placeholder="XXXX-XXXX-XXXX"
          aria-label="รหัสใต้ QR"
          autoCapitalize="characters"
          autoComplete="off"
          required
        />
        <Button type="submit">ตรวจสอบ</Button>
      </form>
      {typed ? (
        <p role="alert" className="mt-2 text-sm text-destructive">
          รหัสต้องมี 12 ตัว ลองดูใต้ QR อีกครั้ง
        </p>
      ) : null}
    </div>
  );
}
