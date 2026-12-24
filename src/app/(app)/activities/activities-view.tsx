"use client";

import { useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { isPast } from "date-fns";
import {
  Calendar,
  CalendarDays,
  CheckCircle2,
  Circle,
  ClipboardCheck,
  GraduationCap,
  List,
  ListChecks,
  Mail,
  Pencil,
  Phone,
  Plus,
  StickyNote,
  Trash2,
  TriangleAlert,
  Users2,
  X,
} from "lucide-react";
import type { Activity, ActivityType } from "@/lib/database.types";
import { PageHeader } from "@/components/app/page-header";
import { Button } from "@/components/ui/button";
import { Chip, ChipRow } from "@/components/ui/chip";
import { DatePicker } from "@/components/ui/date-picker";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Combobox } from "@/components/ui/combobox";
import { Textarea } from "@/components/ui/textarea";
import { Modal, ModalFooter } from "@/components/ui/modal";
import { EmptyState } from "@/components/ui/empty-state";
import { cn } from "@/lib/utils";
import { ASSIGNABLE_LABELS, activityDays, activityWhen, isAssignable, isStaffOnly } from "@/lib/activity-types";
import { isoToBangkokInput } from "@/lib/format";
import { saveActivity, toggleActivity, deleteActivity } from "./actions";
import { MonthCalendar, type CalendarItem } from "@/components/app/month-calendar";
import type { Conflicts } from "@/lib/schedule-conflicts";

type Option = { id: string; name: string };

const TYPES: { value: ActivityType; label: string; icon: typeof Phone }[] = [
  { value: "task", label: "งาน", icon: ListChecks },
  { value: "call", label: "โทร", icon: Phone },
  { value: "meeting", label: ASSIGNABLE_LABELS.meeting, icon: Calendar },
  { value: "email", label: "อีเมล", icon: Mail },
  { value: "note", label: "โน้ต", icon: StickyNote },
  { value: "training", label: ASSIGNABLE_LABELS.training, icon: GraduationCap },
  { value: "exam", label: ASSIGNABLE_LABELS.exam, icon: ClipboardCheck },
];
const typeMeta = (t: ActivityType) => TYPES.find((x) => x.value === t)!;

const FILTERS: { value: "open" | "done" | "all"; label: string }[] = [
  { value: "open", label: "ค้างอยู่" },
  { value: "done", label: "เสร็จแล้ว" },
  { value: "all", label: "ทั้งหมด" },
];

export function ActivitiesView({
  activities,
  technicians,
  crew,
  conflicts,
  companies,
  contacts,
  deals,
}: {
  activities: Activity[];
  technicians: Option[];
  /** Activity id → the technicians booked on it. */
  crew: Record<string, string[]>;
  /** Who is down for two things on one day, across jobs and activities. */
  conflicts: Conflicts;
  companies: Option[];
  contacts: Option[];
  deals: Option[];
}) {
  const router = useRouter();
  const [filter, setFilter] = useState<"open" | "done" | "all">("open");
  const [asCalendar, setAsCalendar] = useState(false);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Activity | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const formRef = useRef<HTMLFormElement>(null);

  const EMPTY = {
    type: "task" as ActivityType,
    subject: "",
    body: "",
    due_date: "",
    end_date: "",
    contact_id: "",
    company_id: "",
    deal_id: "",
    technician_ids: [] as string[],
  };
  const [form, setForm] = useState(EMPTY);
  /**
   * A meeting, a course or an exam is given to technicians, so the form gains a
   * roll call. A course or an exam is about them alone and loses the contact,
   * company and deal pickers; a meeting may be with a customer and keeps them.
   */
  const hasCrew = isAssignable(form.type);
  const hasCustomer = !isStaffOnly(form.type);
  const techName = useMemo(() => {
    const m = new Map(technicians.map((t) => [t.id, t.name]));
    return (id: string) => m.get(id) ?? "—";
  }, [technicians]);

  const nameOf = useMemo(() => {
    const c = new Map(contacts.map((x) => [x.id, x.name]));
    const co = new Map(companies.map((x) => [x.id, x.name]));
    const d = new Map(deals.map((x) => [x.id, x.name]));
    return { c, co, d };
  }, [contacts, companies, deals]);

  const filtered = useMemo(() => {
    return activities.filter((a) =>
      filter === "all" ? true : filter === "done" ? a.done : !a.done
    );
  }, [activities, filter]);

  function openCreate() {
    setEditing(null);
    setForm(EMPTY);
    setError(null);
    setOpen(true);
  }
  function openEdit(a: Activity) {
    setEditing(a);
    setForm({
      type: a.type,
      subject: a.subject,
      body: a.body || "",
      due_date: isoToBangkokInput(a.due_date),
      end_date: isoToBangkokInput(a.end_date),
      contact_id: a.contact_id || "",
      company_id: a.company_id || "",
      deal_id: a.deal_id || "",
      technician_ids: crew[a.id] ?? [],
    });
    setError(null);
    setOpen(true);
  }
  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    startTransition(async () => {
      const res = await saveActivity({
        id: editing?.id,
        ...form,
        due_date: form.due_date || null,
        end_date: form.end_date || null,
        // Fields the type does not have are dropped by the action.
        contact_id: form.contact_id || null,
        company_id: form.company_id || null,
        deal_id: form.deal_id || null,
      });
      if (!res.ok) return setError(res.error);
      setOpen(false);
      router.refresh();
    });
  }
  function toggle(a: Activity) {
    startTransition(async () => {
      const res = await toggleActivity(a.id, !a.done);
      if (!res.ok) alert(res.error);
      else router.refresh();
    });
  }
  function remove(a: Activity) {
    if (!confirm(`ลบ "${a.subject}"?`)) return;
    startTransition(async () => {
      const res = await deleteActivity(a.id);
      if (!res.ok) alert(res.error);
      else router.refresh();
    });
  }

  function related(a: Activity) {
    const on = isAssignable(a.type) ? crew[a.id] ?? [] : [];
    const parts = [
      on.length > 0 && `ช่าง ${on.length} คน · ${on.map(techName).join(", ")}`,
      a.contact_id && nameOf.c.get(a.contact_id),
      a.company_id && nameOf.co.get(a.company_id),
      a.deal_id && nameOf.d.get(a.deal_id),
    ].filter(Boolean);
    return parts as string[];
  }

  /** The clashes this activity is part of, if any. */
  const clashes = (a: Activity) => conflicts.byRecord[a.id] ?? [];

  /** Clashes with an activity in them. Two jobs on one day are the job pages' to tell. */
  const clashCount = useMemo(
    () => Object.values(conflicts.byPerson).filter((on) => on.some((b) => b.kind === "activity")).length,
    [conflicts]
  );

  const calendarItems = useMemo<CalendarItem[]>(
    () =>
      filtered
        .flatMap((a) => {
          const days = a.due_date ? activityDays(a.due_date, a.end_date) : [];
          const nth = (i: number) => (days.length > 1 ? ` (วันที่ ${i + 1}/${days.length})` : "");
          return days.map((date, i) => ({ a, date, nth: nth(i) }));
        })
        .map(({ a, date, nth }) => ({
          id: `${a.id}-${date}`,
          date,
          href: "/activities",
          label: `${typeMeta(a.type).label} · ${a.subject}${nth}`,
          sub: related(a).join(" · ") || undefined,
          tone: (conflicts.byRecord[a.id]
            ? "danger"
            : a.done
              ? "success"
              : "info") as CalendarItem["tone"],
        })),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- related() reads the same props these do
    [filtered, conflicts]
  );

  return (
    <div>
      <PageHeader
        title="กิจกรรม"
        subtitle="งาน, การโทร, โน้ต และมอบหมายประชุม อบรม สอบ ให้ช่าง"
      >
        <Button onClick={openCreate}>
          <Plus className="h-4 w-4" /> เพิ่มกิจกรรม
        </Button>
      </PageHeader>

      {/* The chips give way, not the switch: under a thumb they are one line
          that swipes, and the switch keeps its place at the end of it. */}
      <div className="mb-4 flex items-center gap-2">
        <ChipRow className="flex-1" aria-label="สถานะ">
          {FILTERS.map((f) => (
            <Chip key={f.value} active={filter === f.value} onClick={() => setFilter(f.value)}>
              {f.label}
            </Chip>
          ))}
        </ChipRow>
        <div
          role="group"
          aria-label="มุมมอง"
          className="inline-flex h-(--control-h) shrink-0 overflow-hidden rounded-md border border-border bg-card"
        >
          {[
            { on: false, icon: List, label: "รายการ" },
            { on: true, icon: CalendarDays, label: "ปฏิทิน" },
          ].map((v) => (
            <button
              key={v.label}
              type="button"
              aria-pressed={asCalendar === v.on}
              title={v.label}
              onClick={() => setAsCalendar(v.on)}
              className={cn(
                // The ring is drawn inside: the group clips what spills out.
                "inline-flex items-center gap-1.5 whitespace-nowrap px-3 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring pointer-coarse:px-3.5",
                asCalendar === v.on
                  ? "bg-primary text-primary-foreground focus-visible:ring-white/80 active:opacity-90"
                  : "text-foreground hover:bg-muted active:bg-muted/70"
              )}
            >
              <v.icon className="h-4 w-4" />
              {/* Icons alone on a phone, where the chips need the width. */}
              <span className="max-sm:sr-only">{v.label}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Said once at the top, because a clash is about a person and the rows
          are about activities — you would otherwise have to spot it twice. */}
      {clashCount ? (
        <div className="mb-4 flex items-start gap-2 rounded-lg border border-destructive/40 bg-red-50 px-4 py-3 text-sm text-red-700 dark:bg-red-950/40 dark:text-red-400">
          <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" />
          <div className="min-w-0">
            <div className="font-medium">
              มีช่างถูกจองซ้อนกัน {clashCount} รายการ
            </div>
            <div className="text-xs opacity-90">
              ช่างมีประชุม อบรม หรือสอบ ตรงกับใบงานหรือกิจกรรมอื่นในวันเดียวกัน — รายการที่ชนกันมีเครื่องหมายเตือนกำกับไว้
            </div>
          </div>
        </div>
      ) : null}

      {asCalendar ? <MonthCalendar items={calendarItems} /> : null}

      {asCalendar ? null : filtered.length === 0 ? (
        <EmptyState
          icon={ListChecks}
          title={filter === "done" ? "ยังไม่มีงานที่เสร็จ" : "ยังไม่มีกิจกรรม"}
          description="บันทึกการโทร เพิ่มงานติดตามผล หรือมอบหมายประชุม อบรม สอบ ให้ช่าง"
          action={
            <Button onClick={openCreate}>
              <Plus className="h-4 w-4" /> เพิ่มกิจกรรม
            </Button>
          }
        />
      ) : (
        <div className="overflow-hidden rounded-lg border border-border bg-card shadow-sm">
          {filtered.map((a) => {
            const meta = typeMeta(a.type);
            const Icon = meta.icon;
            const last = a.end_date ?? a.due_date;
            const overdue = !a.done && last && isPast(new Date(last));
            return (
              // On a phone the row is two lines: the text, then the date with
              // the edit and delete buttons. Side by side, the date and two
              // thumb-sized buttons left the subject a third of the screen.
              <div
                key={a.id}
                className="group flex flex-wrap items-start gap-x-3 gap-y-1 border-b border-border px-4 py-3 last:border-0 hover:bg-muted/30 sm:flex-nowrap"
              >
                {/* The padding and its matching negative margin make the
                    20px circle a full target (44px under a thumb) inside the
                    row's own padding, without moving anything. */}
                <button
                  type="button"
                  onClick={() => toggle(a)}
                  className="-m-2 -mt-1.5 shrink-0 rounded-full p-2 text-muted-foreground transition-colors hover:text-primary active:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:-m-3 pointer-coarse:-mt-2.5 pointer-coarse:p-3"
                  aria-label={a.done ? "ทำเครื่องหมายว่ายังไม่เสร็จ" : "ทำเครื่องหมายว่าเสร็จ"}
                >
                  {a.done ? (
                    <CheckCircle2 className="h-5 w-5 text-success" />
                  ) : (
                    <Circle className="h-5 w-5" />
                  )}
                </button>

                <span
                  className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-accent text-accent-foreground"
                  title={meta.label}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span className="sr-only">{meta.label}</span>
                </span>

                <div className="min-w-0 flex-1">
                  <div
                    className={cn(
                      "break-words text-sm font-medium",
                      a.done && "text-muted-foreground line-through"
                    )}
                  >
                    {a.subject}
                  </div>
                  {a.body ? (
                    <div className="truncate text-xs text-muted-foreground">
                      {a.body}
                    </div>
                  ) : null}
                  {related(a).length ? (
                    <div className="mt-1 flex items-start gap-1 text-xs text-muted-foreground">
                      <Users2 className="mt-0.5 h-3 w-3 shrink-0" />
                      <span className="min-w-0 break-words">{related(a).join(" · ")}</span>
                    </div>
                  ) : null}
                  {clashes(a).length ? (
                    <div className="mt-1 flex items-start gap-1 text-xs font-medium text-destructive">
                      <TriangleAlert className="mt-0.5 h-3 w-3 shrink-0" />
                      <span className="min-w-0 break-words">
                        ชนกับ {clashes(a).map((c) => c.label).join(" · ")}
                      </span>
                    </div>
                  ) : null}
                </div>

                {/* The left padding is the circle and the type icon with their
                    gaps, so on a phone the date starts under the subject. */}
                <div className="flex w-full items-center gap-2 pl-[4.25rem] sm:w-auto sm:shrink-0 sm:flex-col sm:items-end sm:gap-1 sm:pl-0">
                  {a.due_date ? (
                    // Two unbreakable halves: beside the buttons on a narrow
                    // phone there is room for the date but not for the word
                    // in front of it, so the line may break between them.
                    <span
                      className={cn(
                        "min-w-0 flex-1 text-xs sm:flex-none sm:text-right",
                        overdue ? "font-medium text-destructive" : "text-muted-foreground"
                      )}
                    >
                      {/* Said in words too: red alone is not a message. */}
                      {overdue ? <span className="whitespace-nowrap">เลยกำหนด </span> : null}
                      {/* A range over several days may break between its two ends. */}
                      {activityWhen(a.due_date, a.end_date)
                        .split(" – ")
                        .map((part, i) => (
                          <span key={i}>
                            {i ? " – " : null}
                            <span className="whitespace-nowrap">{part}</span>
                          </span>
                        ))}
                    </span>
                  ) : null}
                  <div className="row-actions ml-auto flex gap-1 sm:ml-0">
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => openEdit(a)}
                      aria-label={`แก้ไข ${a.subject}`}
                      title="แก้ไข"
                    >
                      <Pencil className="h-4 w-4" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => remove(a)}
                      aria-label={`ลบ ${a.subject}`}
                      title="ลบ"
                    >
                      <Trash2 className="h-4 w-4 text-destructive" />
                    </Button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={editing ? "แก้ไขกิจกรรม" : "เพิ่มกิจกรรม"}
        size="lg"
      >
        <form ref={formRef} onSubmit={submit} className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className={hasCrew ? "sm:col-span-2" : undefined}>
              <Label htmlFor="type">ประเภท</Label>
              <Select
                id="type"
                value={form.type}
                onChange={(e) =>
                  setForm({ ...form, type: e.target.value as ActivityType })
                }
              >
                {TYPES.map((t) => (
                  <option key={t.value} value={t.value}>
                    {t.label}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <Label htmlFor="due_date">{hasCrew ? "เริ่ม" : "กำหนดส่ง"}</Label>
              <DatePicker
                id="due_date"
                align={hasCrew ? "left" : "right"}
                placeholder="เลือกวันและเวลา"
                value={form.due_date}
                onChange={(due_date) =>
                  setForm((f) => ({
                    ...f,
                    due_date,
                    // An end the new start has gone past is no end any more.
                    end_date: due_date && f.end_date > due_date ? f.end_date : "",
                  }))
                }
              />
            </div>
            {hasCrew ? (
              <div>
                <Label htmlFor="end_date">สิ้นสุด</Label>
                <DatePicker
                  id="end_date"
                  align="right"
                  placeholder="เลือกวันและเวลา"
                  defaultTime="17:00"
                  disabled={!form.due_date}
                  value={form.end_date}
                  onChange={(end_date) => setForm((f) => ({ ...f, end_date }))}
                />
              </div>
            ) : null}
          </div>
          <div>
            <Label htmlFor="subject">หัวข้อ *</Label>
            <Input
              id="subject"
              value={form.subject}
              onChange={(e) => setForm({ ...form, subject: e.target.value })}
              required
              autoFocus
            />
          </div>
          <div>
            <Label htmlFor="body">รายละเอียด</Label>
            <Textarea
              id="body"
              value={form.body}
              onChange={(e) => setForm({ ...form, body: e.target.value })}
            />
          </div>
          {hasCrew ? (
            <div>
              <Label htmlFor="crew">มอบหมายช่างเข้า{typeMeta(form.type).label}</Label>
              {form.technician_ids.length ? (
                <div className="mb-2 flex flex-wrap gap-1.5 pointer-coarse:gap-2">
                  {form.technician_ids.map((id, i) => (
                    <span
                      key={id}
                      className="inline-flex max-w-full items-center gap-1 rounded-full bg-accent py-0.5 pl-3 pr-1 text-sm text-accent-foreground pointer-coarse:py-0 pointer-coarse:pr-0"
                    >
                      <span className="min-w-0 truncate">
                        {i + 1}. {techName(id)}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setForm((f) => ({
                            ...f,
                            technician_ids: f.technician_ids.filter((x) => x !== id),
                          }));
                          // Taking a name off is an edit, but a button fires
                          // no change event for the dialog's discard check to
                          // see, so one is sent by hand.
                          formRef.current?.dispatchEvent(new Event("change", { bubbles: true }));
                        }}
                        aria-label={`เอา ${techName(id)} ออก`}
                        title="เอาออก"
                        className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full transition-colors hover:bg-card/60 active:bg-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:h-11 pointer-coarse:w-11"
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
                onChange={(id) =>
                  id &&
                  setForm((f) => ({
                    ...f,
                    technician_ids: f.technician_ids.includes(id)
                      ? f.technician_ids
                      : [...f.technician_ids, id],
                  }))
                }
                placeholder="+ เพิ่มช่าง"
                options={technicians
                  .filter((t) => !form.technician_ids.includes(t.id))
                  .map((t) => ({ value: t.id, label: t.name }))}
              />
            </div>
          ) : null}
          {hasCustomer ? (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <Label htmlFor="contact_id">ผู้ติดต่อ</Label>
              <Combobox
                id="contact_id"
                value={form.contact_id}
                onChange={(v) => setForm({ ...form, contact_id: v })}
                placeholder="—"
                options={contacts.map((c) => ({ value: c.id, label: c.name }))}
              />
            </div>
            <div>
              <Label htmlFor="company_id">บริษัท</Label>
              <Combobox
                id="company_id"
                value={form.company_id}
                onChange={(company_id) => setForm({ ...form, company_id: company_id })}
                placeholder="—"
                options={companies.map((c) => ({ value: c.id, label: c.name }))}
              />
            </div>
            <div>
              <Label htmlFor="deal_id">ดีล</Label>
              <Select
                id="deal_id"
                value={form.deal_id}
                onChange={(e) => setForm({ ...form, deal_id: e.target.value })}
              >
                <option value="">—</option>
                {deals.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </Select>
            </div>
          </div>
          ) : null}
          <ModalFooter>
            {error ? (
              <p role="alert" className="text-destructive">
                {error}
              </p>
            ) : null}
            <Button type="button" variant="secondary" onClick={() => setOpen(false)}>
              ยกเลิก
            </Button>
            <Button type="submit" disabled={pending}>
              {pending ? "กำลังบันทึก…" : editing ? "บันทึกการแก้ไข" : "เพิ่มกิจกรรม"}
            </Button>
          </ModalFooter>
        </form>
      </Modal>
    </div>
  );
}
