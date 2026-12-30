"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, Loader2, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";
import { DatePicker } from "@/components/ui/date-picker";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Modal } from "@/components/ui/modal";
import { bangkokDay, fmtDate } from "@/lib/format";
import { techColor, textOn } from "@/lib/technician-colors";
import { shortName } from "./cal-days";
import { addStandby, deleteStandby } from "./standby-actions";
import type { CalTech, Standby } from "./technician-calendar";

const range = (a: string, b: string) => (a === b ? fmtDate(a) : `${fmtDate(a)} – ${fmtDate(b)}`);

/** Stand by: put people on it for some days, see who is, take one out. */
export function StandbyDialog({
  onClose,
  standby,
  technicians,
}: {
  onClose: () => void;
  standby: Standby[];
  technicians: CalTech[];
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const today = bangkokDay(new Date());
  const [ids, setIds] = useState<string[]>([]);
  const [start, setStart] = useState(today);
  const [end, setEnd] = useState(today);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const people = technicians
    .filter((t) => t.active)
    .sort((a, b) => shortName(a).localeCompare(shortName(b), "th"));
  const techById = new Map(technicians.map((t) => [t.id, t]));
  const listed = standby.filter((s) => s.end >= today).sort((a, b) => a.start.localeCompare(b.start));

  function run(act: () => ReturnType<typeof addStandby>, done: () => void) {
    setError(null);
    setNotice(null);
    startTransition(async () => {
      try {
        const res = await act();
        if (!res.ok) return setError(res.error);
      } catch {
        return setError("บันทึกไม่สำเร็จ — โหลดหน้านี้ใหม่แล้วลองอีกครั้ง");
      }
      done();
      router.refresh();
    });
  }

  function save(e: React.FormEvent) {
    e.preventDefault();
    run(
      () => addStandby({ technicianIds: ids, start, end, note }),
      () => {
        setNotice(`บันทึก Stand by ${ids.length} คน ${range(start, end)} แล้ว`);
        setIds([]);
        setNote("");
      }
    );
  }

  function remove(s: Standby) {
    const who = techById.get(s.technicianId);
    if (!confirm(`ลบ Stand by ${who ? shortName(who) : ""} ${range(s.start, s.end)}?`)) return;
    run(() => deleteStandby(s.id), () => {});
  }

  return (
    <Modal
      open
      onClose={onClose}
      title="Stand by"
      description="ช่างอยู่บ้าน แต่พร้อมเข้าหน้างาน — ยังมอบหมายงานได้ตามปกติ"
      size="lg"
    >
      <div className="space-y-4">
        <form onSubmit={save} className="space-y-3 rounded-md border border-border p-3">
          <div role="group" aria-label="ช่างที่ Stand by">
            <div className="mb-1.5 text-sm font-medium">
              ช่าง{ids.length ? <span className="font-normal text-muted-foreground"> · เลือก {ids.length} คน</span> : null}
            </div>
            <div className="flex max-h-44 flex-wrap gap-1.5 overflow-y-auto overscroll-contain p-0.5">
              {people.map((t) => (
                <Chip
                  key={t.id}
                  active={ids.includes(t.id)}
                  onClick={() => setIds((v) => (v.includes(t.id) ? v.filter((x) => x !== t.id) : [...v, t.id]))}
                >
                  {shortName(t)}
                </Chip>
              ))}
            </div>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="min-w-0">
              <Label htmlFor="standby-start">วันที่เริ่ม</Label>
              <DatePicker
                id="standby-start"
                withTime={false}
                value={start}
                onChange={(v) => {
                  const day = v.slice(0, 10);
                  setStart(day);
                  // The last day follows, so one day takes one pick.
                  if (day > end || end === start) setEnd(day);
                }}
              />
            </div>
            <div className="min-w-0">
              <Label htmlFor="standby-end">วันที่สิ้นสุด</Label>
              <DatePicker id="standby-end" withTime={false} value={end} onChange={(v) => setEnd(v.slice(0, 10))} />
            </div>
          </div>
          <div>
            <Label htmlFor="standby-note">หมายเหตุ (ไม่บังคับ)</Label>
            <Input
              id="standby-note"
              value={note}
              maxLength={200}
              onChange={(e) => setNote(e.target.value)}
              placeholder="เช่น เวรเสาร์-อาทิตย์"
            />
          </div>
          {error ? (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          ) : null}
          {notice ? (
            <p role="status" className="text-sm text-green-700 dark:text-green-400">
              {notice}
            </p>
          ) : null}
          <div className="flex justify-end">
            <Button type="submit" disabled={pending || !ids.length || !start || !end}>
              {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />} บันทึก
            </Button>
          </div>
        </form>

        <div>
          <div className="mb-2 text-sm font-medium">
            วันนี้และที่จะมาถึง <span className="font-normal text-muted-foreground">({listed.length})</span>
          </div>
          {listed.length ? (
            <ul className="max-h-72 divide-y divide-border overflow-auto overscroll-contain rounded-md border border-border">
              {listed.map((s) => {
                const who = techById.get(s.technicianId);
                return (
                  <li key={s.id} className="flex items-center gap-3 py-2 pl-3 pr-1.5 text-sm">
                    {who ? (
                      <span
                        className="max-w-[40%] shrink-0 truncate rounded-full px-2 py-0.5 text-xs font-semibold"
                        style={{ backgroundColor: techColor(who), color: textOn(techColor(who)) }}
                      >
                        {shortName(who)}
                      </span>
                    ) : null}
                    <div className="min-w-0 flex-1">
                      <div className="tabular-nums">{range(s.start, s.end)}</div>
                      {s.note ? <div className="truncate text-xs text-muted-foreground">{s.note}</div> : null}
                    </div>
                    <button
                      type="button"
                      onClick={() => remove(s)}
                      disabled={pending}
                      aria-label={`ลบ Stand by ${who ? shortName(who) : ""} ${range(s.start, s.end)}`}
                      title="ลบ"
                      className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-muted hover:text-destructive active:bg-border/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 pointer-coarse:h-11 pointer-coarse:w-11"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="rounded-md border border-dashed border-border py-6 text-center text-sm text-muted-foreground">
              ยังไม่มีช่าง Stand by
            </p>
          )}
        </div>
      </div>
    </Modal>
  );
}
