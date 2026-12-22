import Image from "next/image";
import type { WorkOrder } from "@/lib/database.types";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { UprightImg } from "@/components/ui/upright-img";
import { fmtDateTime } from "@/lib/format";
import { WO_BILLING, WO_WORK_KINDS } from "../constants";
import { spanLabel } from "./service-report-cards";

type Photo = { id: string; url: string; caption: string | null; rotation?: number };
type Part = {
  id: string;
  name: string;
  qty: number;
  unit?: string | null;
  source?: string | null;
};

/**
 * What has been recorded on a job, for someone who is on its crew but does not
 * lead it: everything the lead's cards hold, as text and pictures rather than
 * as fields. The lead's own cards are forms from end to end, and a page of
 * greyed-out boxes is hard to read on a phone. That a member cannot change
 * anything is enforced by the server (assertMayWork), not by this page.
 */
export function WorkOrderReadOnly({
  workOrder: w,
  crew,
  parts,
  photoGroups,
  onOpenPhoto,
  signatureUrl,
}: {
  workOrder: WorkOrder;
  /** Names of everyone going, the lead included. */
  crew: string[];
  parts: Part[];
  photoGroups: { name: string; photos: Photo[] }[];
  onOpenPhoto: (id: string) => void;
  signatureUrl: string | null;
}) {
  const km =
    w.mileage_start != null && w.mileage_end != null ? w.mileage_end - w.mileage_start : null;
  const kinds = WO_WORK_KINDS.filter((k) => (w.work_kinds ?? []).includes(k.value));
  const withPhotos = photoGroups.filter((g) => g.photos.length);
  const lists = [
    { label: "วัสดุที่ใช้", items: parts.filter((p) => p.source !== "store" && p.source !== "labor") },
    { label: "ของที่เบิกจาก store", items: parts.filter((p) => p.source === "store") },
  ].filter((l) => l.items.length);

  return (
    <div className="grid grid-cols-1 gap-4 sm:gap-6 lg:grid-cols-2">
      <Card>
        <CardHeader>
          <CardTitle>ข้อมูลงาน</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <Row label="ช่างที่ไปงานนี้" value={crew.join(", ")} />
          <Row label="JOB NO. ของลูกค้า" value={w.customer_job_no} />
          <Row label="การเรียกเก็บ" value={WO_BILLING.find((b) => b.value === w.billing)?.label} />
          <Row label="ลักษณะงาน" value={kinds.map((k) => k.label).join(", ")} />
          <Row label="เวลาเริ่มงาน" value={w.started_at && fmtDateTime(w.started_at)} />
          <Row label="เวลาเสร็จงาน" value={w.finished_at && fmtDateTime(w.finished_at)} />
          <Row label="รวมเวลาทำงาน" value={spanLabel(w.started_at, w.finished_at)} />
          <Row
            label="ระยะทาง"
            value={km === null ? null : `${km.toLocaleString("th-TH", { maximumFractionDigits: 1 })} กม.`}
          />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>อาการเสียและการแก้ไข</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <Row label="รหัสอาการเสีย" value={(w.fault_codes ?? []).join(", ")} />
          <Row label="สาเหตุของปัญหา" value={(w.causes ?? []).join(", ")} />
          <Row label="รหัสซ่อม" value={(w.repair_codes ?? []).join(", ")} />
          <Row label="วิธีการแก้ไข" value={w.remedy} />
          <Row label="รายละเอียดงานที่ทำ (ช่างบันทึก)" value={w.technician_remark} />
        </CardContent>
      </Card>

      {lists.map((l) => (
        <Card key={l.label}>
          <CardHeader>
            <CardTitle>
              {l.label}{" "}
              <span className="text-sm font-normal text-muted-foreground">({l.items.length})</span>
            </CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="space-y-2 text-sm">
              {l.items.map((p) => (
                <li key={p.id} className="break-words">
                  {p.name}{" "}
                  <span className="text-muted-foreground">
                    ×{Number(p.qty)}
                    {p.unit ? ` ${p.unit}` : ""}
                  </span>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      ))}

      <Card>
        <CardHeader>
          <CardTitle>รูปหน้างาน</CardTitle>
        </CardHeader>
        <CardContent className="space-y-5">
          {withPhotos.length === 0 ? (
            <p className="text-sm text-muted-foreground">ยังไม่มีรูป</p>
          ) : (
            withPhotos.map((g, i) => (
              <section key={g.name || `--untitled-${i}`} className="space-y-2">
                <h3 className="break-words text-sm font-medium">{g.name || "ไม่มีหัวข้อ"}</h3>
                <div className="grid grid-cols-[repeat(auto-fill,minmax(5.75rem,1fr))] gap-2">
                  {g.photos.map((ph) => (
                    <div key={ph.id} className="min-w-0">
                      <button
                        type="button"
                        onClick={() => onOpenPhoto(ph.id)}
                        aria-label={ph.caption ? `เปิดดูรูป ${ph.caption}` : "เปิดดูรูป"}
                        className="relative block aspect-square w-full overflow-hidden rounded-md border border-border bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <UprightImg
                          src={ph.url}
                          maxEdge={480}
                          turns={ph.rotation ?? 0}
                          alt={ph.caption || "รูปหน้างาน"}
                          className="absolute inset-0 h-full w-full object-cover"
                        />
                      </button>
                      {ph.caption ? (
                        <p className="mt-1 break-words text-xs text-muted-foreground">{ph.caption}</p>
                      ) : null}
                    </div>
                  ))}
                </div>
              </section>
            ))
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>ลายเซ็นลูกค้า</CardTitle>
        </CardHeader>
        <CardContent>
          {signatureUrl ? (
            <div className="flex flex-wrap items-center gap-4">
              <Image
                src={signatureUrl}
                alt="ลายเซ็นลูกค้า"
                width={320}
                height={120}
                unoptimized
                className="h-24 w-auto max-w-full rounded-md border border-border bg-white object-contain"
              />
              <div className="min-w-0 text-sm">
                <div className="break-words font-medium">{w.signed_by || "—"}</div>
                {w.signed_at ? (
                  <div className="whitespace-nowrap text-muted-foreground">
                    {fmtDateTime(w.signed_at)}
                  </div>
                ) : null}
              </div>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">ยังไม่ได้เซ็นรับงาน</p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

/** A label and what was recorded; a dash while it is still empty. */
function Row({ label, value }: { label: string; value: string | null | undefined }) {
  return (
    <div className="min-w-0">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="whitespace-pre-wrap break-words text-sm">{value?.trim() || "—"}</div>
    </div>
  );
}
