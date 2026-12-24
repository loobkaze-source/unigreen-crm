"use client";

import { useState, useTransition } from "react";
import { Clock, FileText, Loader2, Stethoscope, X } from "lucide-react";
import type { WorkOrder } from "@/lib/database.types";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { DatePicker } from "@/components/ui/date-picker";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Chip } from "@/components/ui/chip";
import { Combobox } from "@/components/ui/combobox";
import { TagInput } from "@/components/ui/tag-input";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { bangkokInputToIso, isoToBangkokInput } from "@/lib/format";
import { WO_BILLING, WO_WORK_KINDS } from "../constants";
import type { ActionResult } from "@/lib/action-result";
import {
  saveServiceReport,
  saveWorkOrderDiagnosis,
  type ServiceReportPatch,
} from "../actions";

/**
 * The boxes ticked on the paper form. They wrap rather than swipe: this is a
 * form, and a box scrolled off the side of the row is a box nobody ticks. A
 * full thumb's height on touch, because they are ticked on site.
 */
const TICK = "pointer-coarse:h-11";

type SaveProps = { saving: boolean; dirty: boolean; onClick: () => void };

/**
 * A card's Save. Filled only once something on the card has changed: three
 * cards each with a blue button left nothing on the page reading as the next
 * thing to do, and said nothing about which card still had typing in it.
 */
function SaveButton({ saving, dirty, onClick }: SaveProps) {
  return (
    <Button variant={dirty ? "primary" : "secondary"} onClick={onClick} disabled={saving}>
      {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
      {saving ? "กำลังบันทึก…" : "บันทึก"}
    </Button>
  );
}

/** Save in the card's header, saying so when the card holds unsaved typing. */
function HeaderSave({ saving, dirty, onClick }: SaveProps) {
  return (
    <div className="flex shrink-0 items-center gap-2">
      {/* From sm only: on a phone the title needs the room, and the same
          words sit by the second button under the fields. */}
      {dirty && !saving ? (
        <span className="hidden whitespace-nowrap text-xs text-muted-foreground sm:inline">
          ยังไม่ได้บันทึก
        </span>
      ) : null}
      <SaveButton saving={saving} dirty={dirty} onClick={onClick} />
    </div>
  );
}

/**
 * Save again under the last field, while there is something to save. Below
 * `lg` the cards are one column and can be taller than the screen, so by the
 * time the last field is filled the header's button has scrolled away.
 */
function FooterSave({ saving, dirty, onClick }: SaveProps) {
  if (!dirty) return null;
  return (
    <div className="flex items-center justify-end gap-2 lg:hidden">
      {saving ? null : (
        <span className="whitespace-nowrap text-xs text-muted-foreground">ยังไม่ได้บันทึก</span>
      )}
      <SaveButton saving={saving} dirty onClick={onClick} />
    </div>
  );
}

/** Two lists hold the same values in the same order. */
const sameList = (a: string[], b: string[]) => a.join("\u0000") === b.join("\u0000");
/** …or the same values in any order: ticking a box off and on again moves it
 *  to the end of the list without changing what is ticked. */
const sameSet = (a: string[], b: string[]) => sameList([...a].sort(), [...b].sort());

/** The date picker wants wall-clock, not an ISO instant — and
 *  Bangkok's, so the server render and the phone agree on it. */
const toLocalInput = (iso: string | null) => isoToBangkokInput(iso);
const fromLocalInput = (v: string) => bangkokInputToIso(v);

/**
 * A local editable copy of a server value. Resyncs when the SERVER value
 * changes (the edit modal or another card saved something new), but never
 * clobbers what the user is typing when it hasn't. Without this, a card kept
 * showing — and on its next save, silently writing back — the value from
 * before someone else's edit. Render-phase adjustment: no effect, no flash.
 */
function useServerSynced<T>(server: T): [T, React.Dispatch<React.SetStateAction<T>>] {
  const [value, setValue] = useState(server);
  const [prev, setPrev] = useState(server);
  if (!Object.is(prev, server)) {
    setPrev(server);
    setValue(server);
  }
  return [value, setValue];
}

/** Same, for list values — compared by content, since every router.refresh()
 *  hands the card a fresh array identity. */
function useServerSyncedList(
  server: string[]
): [string[], React.Dispatch<React.SetStateAction<string[]>>] {
  const key = server.join("\u0000");
  const [value, setValue] = useState(server);
  const [prevKey, setPrevKey] = useState(key);
  if (prevKey !== key) {
    setPrevKey(key);
    setValue(server);
  }
  return [value, setValue];
}

/** Every card here saves the same way; only the action underneath differs. */
function useSave<P>(
  action: (id: string, patch: P) => Promise<ActionResult>,
  workOrderId: string,
  onSaved: () => void
) {
  const [saving, setSaving] = useState(false);
  const [pending, startTransition] = useTransition();
  return {
    // `pending` as well: it holds for as long as the transition does, so the
    // button does not let go (and the card call itself unsaved again) in the
    // gap between the server's reply and the refreshed values arriving.
    saving: saving || pending,
    save(patch: P) {
      setSaving(true);
      startTransition(async () => {
        const res = await action(workOrderId, patch);
        setSaving(false);
        if (!res.ok) alert(res.error);
        else onSaved();
      });
    },
  };
}

/**
 * The head of the paper report: its own number, the customer's job number, and
 * the boxes ticked across items 6–14.
 *
 * Items 6–8 are how the visit is charged and only one can be true, so they stay
 * the job's `billing`. Items 9–14 are what was done, and a visit is regularly
 * several of them at once — a repair that ends in a calibration — so those are
 * a set.
 */
export function ServiceReportCard({
  workOrder,
  onSaved,
}: {
  workOrder: WorkOrder;
  onSaved: () => void;
}) {
  const { saving, save } = useSave<ServiceReportPatch>(saveServiceReport, workOrder.id, onSaved);
  const [reportNo, setReportNo] = useServerSynced(workOrder.report_no ?? "");
  const [jobNo, setJobNo] = useServerSynced(workOrder.customer_job_no ?? "");
  const [billing, setBilling] = useServerSynced<string | null>(workOrder.billing);
  const [kinds, setKinds] = useServerSyncedList(workOrder.work_kinds ?? []);

  const toggle = (k: string) =>
    setKinds((ks) => (ks.includes(k) ? ks.filter((x) => x !== k) : [...ks, k]));

  // Trimmed on both sides, as the server trims what it stores: a stray space
  // is not something left to save.
  const dirty =
    reportNo.trim() !== (workOrder.report_no ?? "").trim() ||
    jobNo.trim() !== (workOrder.customer_job_no ?? "").trim() ||
    (billing ?? null) !== (workOrder.billing ?? null) ||
    !sameSet(kinds, workOrder.work_kinds ?? []);
  const submit = () =>
    save({
      report_no: reportNo,
      customer_job_no: jobNo,
      billing,
      work_kinds: kinds,
    });

  return (
    <Card>
      <CardHeader className="flex-row items-center justify-between gap-3">
        <CardTitle className="flex items-center gap-2">
          <FileText className="h-4 w-4 shrink-0" /> รายงานการซ่อม
        </CardTitle>
        <HeaderSave saving={saving} dirty={dirty} onClick={submit} />
      </CardHeader>
      <CardContent className="space-y-4">
        {/* One column again at lg: the card is then half the page, and two
            fields side by side left no room for the long label or a value. */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-1 2xl:grid-cols-2">
          <div>
            <Label htmlFor="report_no">เลขที่รายงาน (SERVICE REPORT NO.)</Label>
            <Input
              id="report_no"
              value={reportNo}
              onChange={(e) => setReportNo(e.target.value)}
              placeholder={
                workOrder.case_id || workOrder.contract_id ? "ระบบออกให้" : "เช่น 96MDD-13832"
              }
            />
            {/* From the case for a fault, or from the contract and the round
                for a scheduled visit — either way the number says what the
                report is about. Still typed over when the technician tears a
                page out of the printed book. */}
            <p className="mt-1 text-xs text-muted-foreground">
              {workOrder.case_id
                ? "ออกให้จากรหัสเคส · ครั้งที่เข้าไปแก้ (แก้เองได้)"
                : workOrder.contract_id
                  ? "ออกให้จากเลขที่สัญญา · ครั้งที่เข้าบริการ (แก้เองได้)"
                  : "ยังไม่ได้ผูกกับเคสหรือสัญญา จึงยังไม่มีเลขให้อัตโนมัติ"}
            </p>
          </div>
          <div>
            <Label htmlFor="customer_job_no">JOB NO. ของลูกค้า</Label>
            <Input
              id="customer_job_no"
              value={jobNo}
              onChange={(e) => setJobNo(e.target.value)}
              placeholder="เช่น 9476691D-1004179"
            />
          </div>
        </div>

        <div>
          <div id="wo_billing_label" className="mb-2 text-sm font-medium">
            การเรียกเก็บ (ข้อ 6–8)
          </div>
          <div role="group" aria-labelledby="wo_billing_label" className="flex flex-wrap gap-2">
            {WO_BILLING.map((b) => (
              <Chip
                key={b.value}
                active={billing === b.value}
                // Tapping the one already on clears it: not every visit is billed.
                onClick={() => setBilling(billing === b.value ? null : b.value)}
                className={TICK}
              >
                {b.label}
              </Chip>
            ))}
          </div>
        </div>

        <div>
          <div id="wo_work_kinds_label" className="mb-2 text-sm font-medium">
            ลักษณะงาน (ข้อ 9–14)
          </div>
          <div role="group" aria-labelledby="wo_work_kinds_label" className="flex flex-wrap gap-2">
            {WO_WORK_KINDS.map((k) => (
              <Chip
                key={k.value}
                active={kinds.includes(k.value)}
                onClick={() => toggle(k.value)}
                className={TICK}
              >
                {k.label}
              </Chip>
            ))}
          </div>
        </div>

        <FooterSave saving={saving} dirty={dirty} onClick={submit} />
      </CardContent>
    </Card>
  );
}

/** "1 ชม. 20 นาที" — the form wants the span, not two timestamps to subtract. */
export function spanLabel(fromIso: string | null, toIso: string | null) {
  if (!fromIso || !toIso) return null;
  const mins = Math.round((new Date(toIso).getTime() - new Date(fromIso).getTime()) / 60000);
  if (!Number.isFinite(mins)) return null;
  if (mins < 0) return "เวลาเสร็จอยู่ก่อนเวลาเริ่ม";
  const h = Math.floor(mins / 60);
  return h ? `${h} ชม.${mins % 60 ? ` ${mins % 60} นาที` : ""}` : `${mins} นาที`;
}

/**
 * "ตอนนี้", beside the field it fills. A whole control rather than a word
 * above the field: it is pressed with a thumb, with the other hand full.
 */
function StampButton({
  what,
  disabled,
  onClick,
}: {
  /** The field it stamps, for a screen reader: the face only says "now". */
  what: string;
  disabled: boolean;
  onClick: () => void;
}) {
  return (
    <Button
      type="button"
      variant="secondary"
      onClick={onClick}
      disabled={disabled}
      aria-label={`ตอนนี้ — ${what}`}
      className="shrink-0 px-3 text-primary"
    >
      ตอนนี้
    </Button>
  );
}

/**
 * เวลาเริ่มงาน–ถึง and ระยะทาง/MILEAGE, with the totals worked out rather than
 * asked for — the paper form has a column for each and they are only ever the
 * difference between the two beside them.
 *
 * The two "ตอนนี้" buttons write and save in one tap, because the moment a
 * technician wants to record is the moment they are standing there with a
 * screwdriver in the other hand.
 */
export function TimeMileageCard({
  workOrder,
  onSaved,
}: {
  workOrder: WorkOrder;
  onSaved: () => void;
}) {
  const { saving, save } = useSave<ServiceReportPatch>(saveServiceReport, workOrder.id, onSaved);
  const [startAt, setStartAt] = useServerSynced(toLocalInput(workOrder.started_at));
  const [endAt, setEndAt] = useServerSynced(toLocalInput(workOrder.finished_at));
  const [from, setFrom] = useServerSynced(workOrder.mileage_start?.toString() ?? "");
  const [to, setTo] = useServerSynced(workOrder.mileage_end?.toString() ?? "");

  const span = spanLabel(fromLocalInput(startAt), fromLocalInput(endAt));
  const backwards = span === "เวลาเสร็จอยู่ก่อนเวลาเริ่ม";
  const km =
    from !== "" && to !== "" && Number.isFinite(Number(from)) && Number.isFinite(Number(to))
      ? Number(to) - Number(from)
      : null;

  const patch = () => ({
    started_at: fromLocalInput(startAt),
    finished_at: fromLocalInput(endAt),
    mileage_start: from === "" ? null : Number(from),
    mileage_end: to === "" ? null : Number(to),
  });

  /** Stamp now into one of the two and save straight away. */
  function stamp(which: "start" | "end") {
    const now = toLocalInput(new Date().toISOString());
    if (which === "start") setStartAt(now);
    else setEndAt(now);
    save({
      ...patch(),
      [which === "start" ? "started_at" : "finished_at"]: fromLocalInput(now),
    });
  }

  // The mileage is compared as numbers, the way it is stored: "12.0" typed
  // over 12 is nothing to save.
  const asNumber = (v: string) => (v === "" ? null : Number(v));
  const dirty =
    startAt !== toLocalInput(workOrder.started_at) ||
    endAt !== toLocalInput(workOrder.finished_at) ||
    asNumber(from) !== (workOrder.mileage_start ?? null) ||
    asNumber(to) !== (workOrder.mileage_end ?? null);

  return (
    <Card>
      <CardHeader className="flex-row items-center justify-between gap-3">
        <CardTitle className="flex items-center gap-2">
          <Clock className="h-4 w-4 shrink-0" /> เวลาและระยะทาง
        </CardTitle>
        <HeaderSave saving={saving} dirty={dirty} onClick={() => save(patch())} />
      </CardHeader>
      <CardContent className="space-y-4">
        {/* One column again at lg, where the card is half the page: a date
            and a time do not fit a field 144px wide. */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-1 2xl:grid-cols-2">
          <div>
            <Label htmlFor="started_at">เวลาเริ่มงาน</Label>
            <div className="flex gap-2">
              <div className="min-w-0 flex-1">
                <DatePicker
                  id="started_at"
                  placeholder="เลือกวันและเวลา"
                  value={startAt}
                  onChange={setStartAt}
                />
              </div>
              <StampButton
                what="เวลาเริ่มงาน"
                disabled={saving}
                onClick={() => stamp("start")}
              />
            </div>
          </div>
          <div>
            <Label htmlFor="finished_at">เวลาเสร็จงาน</Label>
            <div className="flex gap-2">
              <div className="min-w-0 flex-1">
                <DatePicker
                  id="finished_at"
                  defaultTime="17:00"
                  placeholder="เลือกวันและเวลา"
                  value={endAt}
                  onChange={setEndAt}
                />
              </div>
              <StampButton
                what="เวลาเสร็จงาน"
                disabled={saving}
                onClick={() => stamp("end")}
              />
            </div>
          </div>
        </div>
        {span ? (
          <p className={cn("text-sm", backwards ? "text-destructive" : "text-muted-foreground")}>
            รวมเวลาทำงาน <span className="font-medium text-foreground">{span}</span>
          </p>
        ) : null}

        {/* Two short numbers: side by side at every width, a phone included. */}
        <div className="grid grid-cols-2 gap-3">
          <div>
            <Label htmlFor="mileage_start">เลขไมล์ออก (กม.)</Label>
            <Input
              id="mileage_start"
              type="number"
              inputMode="decimal"
              min="0"
              step="0.1"
              value={from}
              onChange={(e) => setFrom(e.target.value)}
            />
          </div>
          <div>
            <Label htmlFor="mileage_end">เลขไมล์กลับ (กม.)</Label>
            <Input
              id="mileage_end"
              type="number"
              inputMode="decimal"
              min="0"
              step="0.1"
              value={to}
              onChange={(e) => setTo(e.target.value)}
            />
          </div>
        </div>
        {km != null ? (
          <p className={cn("text-sm", km < 0 ? "text-destructive" : "text-muted-foreground")}>
            {km < 0 ? (
              "เลขไมล์กลับน้อยกว่าเลขไมล์ออก"
            ) : (
              <>
                รวมระยะทาง{" "}
                <span className="font-medium text-foreground">
                  {km.toLocaleString("th-TH", { maximumFractionDigits: 1 })} กม.
                </span>
              </>
            )}
          </p>
        ) : null}

        <FooterSave saving={saving} dirty={dirty} onClick={() => save(patch())} />
      </CardContent>
    </Card>
  );
}

/**
 * How the job was closed, in the shape the old system asked for it: a code for
 * the symptom, a code for the fix, the cause and the remedy in words, and
 * everyone who was there.
 *
 * The two code fields are typed into, but offer every code already used, so the
 * vocabulary settles by itself — nobody had to key a catalogue in first, and
 * F01 stops being written three different ways by the third job.
 */
export function DiagnosisCard({
  workOrder,
  technicians,
  crewIds,
  faultCodes,
  repairCodes,
  causeTags,
  onSaved,
}: {
  workOrder: WorkOrder;
  technicians: { id: string; name: string }[];
  crewIds: string[];
  /** Values used on other jobs, offered while typing. */
  faultCodes: string[];
  repairCodes: string[];
  causeTags: string[];
  onSaved: () => void;
}) {
  const { saving, save } = useSave(saveWorkOrderDiagnosis, workOrder.id, onSaved);
  const [fault, setFault] = useServerSyncedList(workOrder.fault_codes ?? []);
  const [repair, setRepair] = useServerSyncedList(workOrder.repair_codes ?? []);
  const [causes, setCauses] = useServerSyncedList(workOrder.causes ?? []);
  const [remedy, setRemedy] = useServerSynced(workOrder.remedy ?? "");
  const [crew, setCrew] = useServerSyncedList(crewIds);

  const nameOf = (id: string) => technicians.find((t) => t.id === id)?.name ?? "—";

  // The crew is compared as a set: it is stored as who was there, and comes
  // back in the order they were added rather than the order shown here.
  const dirty =
    !sameList(fault, workOrder.fault_codes ?? []) ||
    !sameList(repair, workOrder.repair_codes ?? []) ||
    !sameList(causes, workOrder.causes ?? []) ||
    remedy.trim() !== (workOrder.remedy ?? "").trim() ||
    !sameSet(crew, crewIds);
  const submit = () =>
    save({
      fault_codes: fault,
      repair_codes: repair,
      causes,
      remedy,
      technician_ids: crew,
    });

  return (
    <Card>
      <CardHeader className="flex-row items-center justify-between gap-3">
        <CardTitle className="flex items-center gap-2">
          <Stethoscope className="h-4 w-4 shrink-0" /> อาการเสียและการแก้ไข
        </CardTitle>
        <HeaderSave saving={saving} dirty={dirty} onClick={submit} />
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <Label htmlFor="fault_codes">รหัสอาการเสีย</Label>
            <TagInput
              id="fault_codes"
              value={fault}
              onChange={setFault}
              suggestions={faultCodes}
              placeholder="เช่น F01 : ไม่อ่านค่าระดับน้ำมัน — คั่นด้วยจุลภาค"
            />
          </div>
          <div>
            <Label htmlFor="repair_codes">รหัสซ่อม</Label>
            <TagInput
              id="repair_codes"
              value={repair}
              onChange={setRepair}
              suggestions={repairCodes}
              placeholder="เช่น S03 : เปลี่ยนอุปกรณ์ใหม่ — คั่นด้วยจุลภาค"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <Label htmlFor="causes">สาเหตุของปัญหา</Label>
            <TagInput
              id="causes"
              value={causes}
              onChange={setCauses}
              suggestions={causeTags}
              placeholder="เช่น ไฟกระชาก — คั่นด้วยจุลภาค"
            />
          </div>
          <div>
            <Label htmlFor="remedy">วิธีการแก้ไข</Label>
            <Textarea
              id="remedy"
              rows={3}
              value={remedy}
              onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) => setRemedy(e.target.value)}
              placeholder="แก้อย่างไร เปลี่ยนอะไรไป"
            />
          </div>
        </div>

        <div>
          <Label htmlFor="crew">รายชื่อช่าง</Label>
          {crew.length ? (
            <div className="mb-2 flex flex-wrap gap-1.5 pointer-coarse:gap-x-2 pointer-coarse:gap-y-3">
              {crew.map((id, i) => (
                <span
                  key={id}
                  className="inline-flex max-w-full items-center gap-1 rounded-full bg-accent px-2.5 py-1 text-sm text-accent-foreground pointer-coarse:py-1.5"
                >
                  <span className="min-w-0 break-words">
                    {i + 1}. {nameOf(id)}
                  </span>
                  {/* Under a thumb the cross gets a full 44px target of its own;
                      the negative margins stop it making the pill any taller. */}
                  <button
                    type="button"
                    onClick={() => setCrew((c) => c.filter((x) => x !== id))}
                    aria-label={`เอา ${nameOf(id)} ออก`}
                    className="-my-0.5 flex shrink-0 items-center justify-center rounded-full p-1 hover:bg-muted active:bg-border/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:-my-3 pointer-coarse:-mr-2.5 pointer-coarse:h-11 pointer-coarse:w-11"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </span>
              ))}
            </div>
          ) : null}
          <Combobox
            id="crew"
            value=""
            onChange={(id) => id && setCrew((c) => (c.includes(id) ? c : [...c, id]))}
            placeholder="+ เพิ่มช่างที่เข้าหน้างาน"
            options={technicians
              .filter((t) => !crew.includes(t.id))
              .map((t) => ({ value: t.id, label: t.name }))}
          />
        </div>

        <FooterSave saving={saving} dirty={dirty} onClick={submit} />
      </CardContent>
    </Card>
  );
}
