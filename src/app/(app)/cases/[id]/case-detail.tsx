"use client";

import { useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  Box,
  Building2,
  FileText,
  Loader2,
  MapPin,
  Paperclip,
  Pencil,
  Phone,
  Plus,
  Trash2,
  User,
  Users,
  Wrench,
} from "lucide-react";
import type { Case, CaseStatus, SlaPriority, WorkOrderStatus } from "@/lib/database.types";
import { SLA_STOP_UNRECORDED, proposedDue, slaCountsToFix, slaDueLabel, slaMeta, type SlaRegion } from "@/lib/sla";
import { SlaStateBadge } from "@/components/app/sla-state-badge";
import { SlaPicker } from "@/components/app/sla-picker";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Chip } from "@/components/ui/chip";
import { LinkPending } from "@/components/ui/link-pending";
import { Combobox } from "@/components/ui/combobox";
import { DatePicker } from "@/components/ui/date-picker";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { SiteName } from "@/components/app/site-name";
import { bangkokInputToIso, fmtDate, fmtDateTime, isoToBangkokInput } from "@/lib/format";
import { createClient } from "@/lib/supabase/client";
import { shrinkImage } from "@/lib/image";
import { canMoveCase } from "@/lib/case-status";
import { CASE_STATUS, caseStatusMeta } from "../constants";
import { AcceptMark } from "../../work-orders/accept-mark";
import { SEEKING, billingBadgeText, billingMeta, seekingTech, statusMeta as woStatusMeta, woCode, woTypeOptions } from "../../work-orders/constants";
import {
  saveCase,
  updateCaseStatus,
  addCaseAttachment,
  deleteCaseAttachment,
} from "../actions";

type Option = { id: string; name: string };
type CaseAsset = {
  id: string;
  name: string;
  serial: string | null;
  status: string;
  condition: "operational" | "degraded" | "down" | null;
};
type Attachment = { id: string; name: string; mime: string; url: string };
type CaseWorkOrder = {
  id: string;
  number: number | null;
  report_no: string | null;
  title: string;
  status: string;
  job_class: string | null;
  /** Marked มีค่าซ่อม. */
  chargeable: boolean;
  accepted_at: string | null;
  /** รับงาน was pressed for the technician by an admin or dispatcher. */
  accepted_for: boolean;
  scheduled_start: string | null;
  completed_at: string | null;
  technicianName: string | null;
  crewNames: string[];
};

const CONDITION_LABEL: Record<string, string> = {
  operational: "ใช้งานได้",
  degraded: "พอใช้งานได้",
  down: "ใช้งานไม่ได้",
};
const CONDITION_TONE: Record<string, "success" | "warning" | "danger"> = {
  operational: "success",
  degraded: "warning",
  down: "danger",
};

export function CaseDetail({
  changeLog,
  quotations,
  caseRow,
  respondedAt,
  companyName,
  site,
  contact,
  caseAssets,
  attachments,
  workOrders,
  ownerName,
  supporterName,
  supporters,
  dispatchers,
  canManage,
  canSettle,
  billing,
  orgId,
  status,
}: {
  /** The record's own history, rendered on the server and handed in. */
  changeLog?: React.ReactNode;
  /** ใบเสนอราคา, for a customer that is sent one from here. */
  quotations?: React.ReactNode;
  caseRow: Case;
  /** When a technician first started work on the case — the SLA clock stop. */
  respondedAt: string | null;
  companyName: string | null;
  site: { id: string; name: string } | null;
  contact: { name: string; phone: string | null } | null;
  caseAssets: CaseAsset[];
  attachments: Attachment[];
  workOrders: CaseWorkOrder[];
  ownerName: string | null;
  supporterName: string | null;
  /** Members holding Technical Supporter — assignable on the case. */
  supporters: Option[];
  /** Members holding Dispatcher — offered for ผู้รับผิดชอบ. */
  dispatchers: Option[];
  canManage: boolean;
  /** Accounting or admin: may record a billed case as ชำระแล้ว. */
  canSettle: boolean;
  /** paid / warranty / contract, from the case's jobs. */
  billing?: string;
  orgId: string;
  status: CaseStatus;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [statusBusy, setStatusBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const buildForm = () => ({
    subject: caseRow.subject,
    case_type: caseRow.case_type || "",
    case_from: caseRow.case_from || "",
    customer_wo_ref: caseRow.customer_wo_ref || "",
    employee: caseRow.employee || "",
    team: caseRow.team || "",
    supporter_id: caseRow.supporter_id || "",
    case_date: isoToBangkokInput(caseRow.case_date),
    sla_priority: (caseRow.sla_priority ?? "") as SlaPriority | "",
    sla_due_at: isoToBangkokInput(caseRow.sla_due_at),
    note: caseRow.note || "",
    action: caseRow.action || "",
  });
  const [form, setForm] = useState(buildForm);
  // True while the due time is the one the priority proposed (see the list's
  // form): a saved due time is someone's decision and moves only when they do.
  const [dueAuto, setDueAuto] = useState(!caseRow.sla_due_at);
  // Where an EV station is, for its resolution time (not stored).
  const [slaRegion, setSlaRegion] = useState<SlaRegion>("metro");
  const sla = slaMeta(caseRow.sla_priority);
  // Resync when the server row actually changes (a save elsewhere) — but a
  // background refresh must not wipe what's being typed.
  const [prevUpdated, setPrevUpdated] = useState(caseRow.updated_at);
  if (prevUpdated !== caseRow.updated_at) {
    setPrevUpdated(caseRow.updated_at);
    setForm(buildForm());
    setDueAuto(!caseRow.sla_due_at);
  }

  const proposedInput = (p: SlaPriority | "", caseDate: string, region: SlaRegion = slaRegion) =>
    // A case with no date counts from when it was logged.
    p
      ? isoToBangkokInput(proposedDue(p, bangkokInputToIso(caseDate) ?? caseRow.created_at, region))
      : "";
  function changeSlaPriority(p: SlaPriority | "") {
    setForm((f) => ({
      ...f,
      sla_priority: p,
      // A new priority is a new promise: its due time replaces the old one.
      sla_due_at: proposedInput(p, f.case_date),
    }));
    setDueAuto(true);
  }
  function changeSlaRegion(r: SlaRegion) {
    setSlaRegion(r);
    // A different region is a different promise, as a new priority is.
    setForm((f) => ({ ...f, sla_due_at: proposedInput(f.sla_priority, f.case_date, r) }));
    setDueAuto(true);
  }
  function changeCaseDate(v: string) {
    setForm((f) => ({
      ...f,
      case_date: v,
      sla_due_at: f.sla_priority && dueAuto ? proposedInput(f.sla_priority, v) : f.sla_due_at,
    }));
  }

  function set<K extends keyof ReturnType<typeof buildForm>>(k: K, v: string) {
    setForm((f) => ({ ...f, [k]: v }));
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSaving(true);
    startTransition(async () => {
      // saveCase writes the full record, so the fields this page does not
      // edit (customer, site, machines) ride through unchanged.
      const res = await saveCase({
        id: caseRow.id,
        subject: form.subject,
        status,
        case_type: form.case_type,
        case_from: form.case_from,
        customer_wo_ref: form.customer_wo_ref,
        note: form.note,
        action: form.action,
        employee: form.employee,
        team: form.team,
        company_id: caseRow.company_id,
        contact_id: caseRow.contact_id,
        site_id: caseRow.site_id,
        supporter_id: form.supporter_id || null,
        assets: caseAssets.map((a) => ({ equipment_id: a.id, condition: a.condition })),
        case_date: form.case_date || null,
        sla_priority: form.sla_priority || null,
        sla_due_at: form.sla_due_at || null,
      });
      setSaving(false);
      if (!res.ok) return setError(res.error);
      router.refresh();
    });
  }

  function changeStatus(next: CaseStatus) {
    if (next === status || statusBusy) return;
    setStatusBusy(true);
    startTransition(async () => {
      const res = await updateCaseStatus(caseRow.id, next);
      setStatusBusy(false);
      if (!res.ok) alert(res.error);
      router.refresh();
    });
  }

  // ---- Attachments ---------------------------------------------------------
  const fileRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  async function uploadFiles(files: FileList | null) {
    if (!files || files.length === 0) return;
    const chosen = Array.from(files);
    setUploading(true);
    try {
      const supabase = createClient();
      const errors = (
        await Promise.all(
          chosen.map(async (original) => {
            try {
              const file = await shrinkImage(original);
              const ext = file.name.split(".").pop() || "bin";
              const rand = Math.random().toString(36).slice(2, 8);
              const path = `${orgId}/${caseRow.id}/${Date.now()}-${rand}.${ext}`;
              const { error: upErr } = await supabase.storage
                .from("case-files")
                .upload(path, file, { cacheControl: "3600", upsert: false });
              if (upErr) return `${file.name}: ${upErr.message}`;
              const r = await addCaseAttachment(caseRow.id, path, file.name, file.type);
              return r.ok ? null : `${file.name}: ${r.error}`;
            } catch (e) {
              return `${original.name}: ${e instanceof Error ? e.message : "อัปโหลดล้มเหลว"}`;
            }
          })
        )
      ).filter(Boolean);
      if (errors.length > 0) alert("แนบไฟล์ไม่สำเร็จบางไฟล์:\n" + errors.join("\n"));
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
    router.refresh();
  }
  function removeAttachment(a: Attachment) {
    if (!confirm(`ลบไฟล์แนบ "${a.name}"?`)) return;
    startTransition(async () => {
      const res = await deleteCaseAttachment(a.id);
      if (!res.ok) alert(res.error);
      else router.refresh();
    });
  }

  const meta = caseStatusMeta(status);
  // The current status and the ones this member may move the case to.
  const statusChoices = CASE_STATUS.filter((s) =>
    canMoveCase(status, s.value, { canManage, canSettle })
  );

  // Everyone this case touches, deduplicated, with why they're on it.
  const people: { name: string; role: string; hint?: string | null }[] = [];
  if (ownerName) people.push({ name: ownerName, role: "ผู้เปิดเคส" });
  if (caseRow.employee) people.push({ name: caseRow.employee, role: "ผู้รับผิดชอบ" });
  if (supporterName) people.push({ name: supporterName, role: "Technical Supporter" });
  if (caseRow.team) people.push({ name: caseRow.team, role: "ทีม" });
  const techSeen = new Set<string>();
  for (const w of workOrders) {
    for (const n of [w.technicianName, ...w.crewNames]) {
      if (n && !techSeen.has(n)) {
        techSeen.add(n);
        people.push({ name: n, role: "ช่าง", hint: woCode(w) });
      }
    }
  }
  if (contact) people.push({ name: contact.name, role: "ผู้ติดต่อลูกค้า", hint: contact.phone });

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <Link
          href="/cases"
          className="inline-flex min-h-(--control-h) items-center gap-2 rounded-lg border border-border bg-card px-4 py-2 text-sm font-semibold shadow-sm transition-colors hover:border-primary hover:text-primary active:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <LinkPending>
            <ArrowLeft className="h-4 w-4" />
          </LinkPending>
          กลับไปรายการเคส
        </Link>
        {/* The whole form, customer, site and machines included, which the
            details card below does not hold. */}
        {canManage ? (
          <Link
            href={`/cases?edit=${caseRow.id}`}
            className="inline-flex min-h-(--control-h) items-center gap-2 rounded-lg border border-border bg-card px-4 py-2 text-sm font-semibold shadow-sm transition-colors hover:border-primary hover:text-primary active:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <LinkPending>
              <Pencil className="h-4 w-4" />
            </LinkPending>
            แก้ไขเคส
          </Link>
        ) : null}
      </div>

      {/* Header */}
      <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="whitespace-nowrap font-mono text-sm text-muted-foreground">
              {caseRow.code ?? "—"}
            </span>
            <Badge tone={meta.tone}>{meta.label}</Badge>
            {billing && billingMeta(billing) ? (
              <Badge tone={billingMeta(billing)!.tone}>{billingBadgeText(billing)}</Badge>
            ) : null}
          </div>
          <h1 className="mt-1 break-words text-xl font-bold tracking-tight">{caseRow.subject}</h1>
          {caseRow.customer_wo_ref ? (
            <div className="mt-0.5 font-mono text-xs text-muted-foreground [overflow-wrap:anywhere]">
              WO/QO {caseRow.customer_wo_ref}
            </div>
          ) : null}
          {sla ? (
            <div className="mt-2 flex flex-wrap items-center gap-1.5 text-sm">
              <Badge tone={sla.tone}>SLA {sla.short}</Badge>
              <SlaStateBadge c={caseRow} stoppedAt={respondedAt} />
              <span className="min-w-0 break-words text-muted-foreground">
                {sla.label} · {slaDueLabel(caseRow.sla_priority)} {fmtDateTime(caseRow.sla_due_at)}
                {respondedAt && respondedAt !== SLA_STOP_UNRECORDED
                  ? ` · ${slaCountsToFix(caseRow.sla_priority) ? "แก้ไขเสร็จ" : "เริ่มงาน"} ${fmtDateTime(respondedAt)}`
                  : ""}
              </span>
            </div>
          ) : null}
        </div>
        {statusChoices.length > 1 ? (
          // Setting the status, not filtering by it: the pills wrap at every
          // width so all of them stay in sight, where a swiped row would hide
          // the last one on a phone.
          <div
            role="group"
            aria-label="สถานะเคส"
            aria-busy={statusBusy}
            className={cn(
              "flex flex-wrap gap-1.5 pointer-coarse:gap-2 sm:max-w-[55%] sm:shrink-0 sm:justify-end",
              statusBusy && "pointer-events-none opacity-50"
            )}
          >
            {statusChoices.map((s) => (
              <Chip
                key={s.value}
                active={status === s.value}
                onClick={() => changeStatus(s.value)}
              >
                {s.label}
              </Chip>
            ))}
          </div>
        ) : null}
      </div>

      <div className="grid grid-cols-1 gap-4 sm:gap-6 lg:grid-cols-2">
        {/* Customer / place */}
        <Card className="min-w-0">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Building2 className="h-4 w-4 shrink-0" /> ลูกค้าและสถานที่
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <div className="flex items-start gap-2">
              <Building2 className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
              <div className="min-w-0">
                <div className="text-xs text-muted-foreground">ลูกค้า</div>
                <div className="break-words">{companyName ?? "—"}</div>
              </div>
            </div>
            <div className="flex items-start gap-2">
              <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
              <div className="min-w-0">
                <div className="text-xs text-muted-foreground">ไซต์</div>
                {site ? (
                  // Under a thumb the link reaches into the space above and
                  // below its line: a full-height target, the card no taller.
                  <Link
                    href={`/sites/${site.id}`}
                    className="break-words rounded text-primary hover:underline active:opacity-70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:-my-3 pointer-coarse:inline-block pointer-coarse:py-3"
                  >
                    <SiteName stored={site.name} />
                  </Link>
                ) : (
                  "—"
                )}
              </div>
            </div>
            <div className="flex items-start gap-2">
              <User className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
              <div className="min-w-0">
                <div className="text-xs text-muted-foreground">ผู้ติดต่อ</div>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span className="min-w-0 break-words">{contact?.name ?? "—"}</span>
                  {/* Calling the contact is what this line is for on site, so
                      under a thumb the number is a full-height target. */}
                  {contact?.phone ? (
                    <a
                      href={`tel:${contact.phone}`}
                      className="inline-flex items-center gap-1 whitespace-nowrap rounded-md text-primary hover:underline active:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:-mx-2 pointer-coarse:min-h-(--control-h) pointer-coarse:px-2"
                    >
                      <Phone className="h-4 w-4" /> {contact.phone}
                    </a>
                  ) : null}
                </div>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Affected machines */}
        <Card className="min-w-0">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Box className="h-4 w-4 shrink-0" /> เครื่องที่มีปัญหา ({caseAssets.length})
            </CardTitle>
          </CardHeader>
          <CardContent>
            {caseAssets.length === 0 ? (
              <p className="py-4 text-center text-sm text-muted-foreground">
                ยังไม่ได้ระบุเครื่อง{canManage ? " — เพิ่มได้จากปุ่มแก้ไขเคสด้านบน" : ""}
              </p>
            ) : (
              <div className="space-y-1.5">
                {caseAssets.map((a) => (
                  <div
                    key={a.id}
                    className="flex items-center justify-between gap-2 rounded-md pr-1 hover:bg-muted/40 has-[a:active]:bg-muted/70"
                  >
                    {/* The padding is the link's, so the whole line opens the
                        asset. A long name wraps: the serial after it is what
                        tells two machines of one model apart. */}
                    <Link
                      href={`/assets/${a.id}`}
                      className="min-w-0 flex-1 break-words rounded-md py-1.5 pl-1 text-sm hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:py-3"
                    >
                      {a.name}
                      {a.serial ? (
                        <span className="ml-1 font-mono text-xs text-muted-foreground [overflow-wrap:anywhere]">
                          {a.serial}
                        </span>
                      ) : null}
                    </Link>
                    {a.condition ? (
                      <Badge tone={CONDITION_TONE[a.condition]} className="shrink-0">
                        {CONDITION_LABEL[a.condition]}
                      </Badge>
                    ) : null}
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        {/* Editable details */}
        <Card className="min-w-0 lg:col-span-2">
          <CardHeader className="flex-row items-center justify-between gap-2">
            <CardTitle className="flex items-center gap-2">
              <Pencil className="h-4 w-4 shrink-0" /> รายละเอียดเคส
            </CardTitle>
            {/* From sm up the form fits a screen and saves from here. On a
                phone it is several screens long, so the button (and the
                error) move to its end — see the foot of the form. */}
            {canManage ? (
              <Button className="max-sm:hidden" onClick={submit} disabled={saving || pending}>
                {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                {saving ? "กำลังบันทึก…" : "บันทึก"}
              </Button>
            ) : null}
          </CardHeader>
          <CardContent>
            <form onSubmit={submit} className="space-y-4">
              {error ? (
                <p
                  role="alert"
                  className="break-words rounded-md bg-red-50 px-3 py-2 text-sm text-red-700 max-sm:hidden"
                >
                  {error}
                </p>
              ) : null}
              {/* Each grid names its one column below sm: left to itself a
                  grid sizes that column to its widest child. */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="min-w-0">
                  <Label htmlFor="subject">หัวข้อ *</Label>
                  <Input
                    id="subject"
                    value={form.subject}
                    onChange={(e) => set("subject", e.target.value)}
                    disabled={!canManage}
                    required
                  />
                </div>
                <div>
                  <Label htmlFor="customer_wo_ref">WO ของลูกค้า หรือ QO จาก TRCloud</Label>
                  <Input
                    id="customer_wo_ref"
                    value={form.customer_wo_ref}
                    onChange={(e) => set("customer_wo_ref", e.target.value)}
                    disabled={!canManage}
                    // A code, not prose: a phone's autocorrect would rewrite it.
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-3">
                <div>
                  <Label htmlFor="case_type">ประเภท</Label>
                  <Combobox
                    id="case_type"
                    value={form.case_type}
                    onChange={(v) => set("case_type", v)}
                    disabled={!canManage}
                    placeholder="— เลือกประเภท —"
                    options={woTypeOptions(form.case_type)}
                  />
                </div>
                <div>
                  <Label htmlFor="case_from">แจ้งจาก</Label>
                  <Input
                    id="case_from"
                    value={form.case_from}
                    onChange={(e) => set("case_from", e.target.value)}
                    disabled={!canManage}
                  />
                </div>
                <div>
                  <Label htmlFor="case_date">วันที่</Label>
                  <DatePicker
                    id="case_date"
                    value={form.case_date}
                    disabled={!canManage}
                    onChange={(v) => canManage && changeCaseDate(v)}
                  />
                </div>
              </div>
              <SlaPicker
                priority={form.sla_priority}
                due={form.sla_due_at}
                region={slaRegion}
                disabled={!canManage}
                onPriority={changeSlaPriority}
                onRegion={changeSlaRegion}
                onDue={(v) => {
                  setDueAuto(false);
                  set("sla_due_at", v);
                }}
              />
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-3">
                <div>
                  <Label htmlFor="employee">ผู้รับผิดชอบ</Label>
                  <Combobox
                    id="employee"
                    value={form.employee}
                    onChange={(v) => set("employee", v)}
                    disabled={!canManage}
                    placeholder="— ไม่ระบุ —"
                    options={[
                      ...dispatchers.map((d) => ({ value: d.name, label: d.name })),
                      ...(form.employee &&
                      !dispatchers.some((d) => d.name === form.employee)
                        ? [{ value: form.employee, label: form.employee, hint: "ค่าเดิมในเคสนี้" }]
                        : []),
                    ]}
                  />
                </div>
                <div>
                  <Label htmlFor="team">ทีม</Label>
                  <Input
                    id="team"
                    value={form.team}
                    onChange={(e) => set("team", e.target.value)}
                    disabled={!canManage}
                  />
                </div>
                <div>
                  <Label htmlFor="supporter_id">Technical Supporter</Label>
                  <Select
                    id="supporter_id"
                    value={form.supporter_id}
                    onChange={(e) => set("supporter_id", e.target.value)}
                    disabled={!canManage}
                  >
                    <option value="">— ไม่ระบุ —</option>
                    {supporters.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </Select>
                </div>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <Label htmlFor="note">รายละเอียด / อาการ</Label>
                  <Textarea
                    id="note"
                    rows={4}
                    value={form.note}
                    onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) =>
                      set("note", e.target.value)
                    }
                    disabled={!canManage}
                  />
                </div>
                <div>
                  <Label htmlFor="action">การดำเนินการ</Label>
                  <Textarea
                    id="action"
                    rows={4}
                    value={form.action}
                    onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) =>
                      set("action", e.target.value)
                    }
                    disabled={!canManage}
                  />
                </div>
              </div>
              {/* Customer / site / machines are structural — they cascade into
                  asset states, so they stay behind the edit dialog on /cases. */}
              <p className="text-xs text-muted-foreground">
                เปลี่ยนลูกค้า ไซต์ หรือรายการเครื่อง ได้จากปุ่มดินสอในหน้ารายการเคส
              </p>
              {/* The phone's save button: the fields are stacked there, and by
                  the last of them the card's header is screens away. The
                  error sits with it. A plain button like the header's, so
                  Enter in a field still does not save. */}
              {canManage ? (
                <div className="space-y-2 sm:hidden">
                  {error ? (
                    <p role="alert" className="break-words text-sm text-destructive">
                      {error}
                    </p>
                  ) : null}
                  <Button
                    type="button"
                    className="w-full"
                    onClick={submit}
                    disabled={saving || pending}
                  >
                    {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                    {saving ? "กำลังบันทึก…" : "บันทึก"}
                  </Button>
                </div>
              ) : null}
            </form>
          </CardContent>
        </Card>

        {/* Work orders raised for this case */}
        <Card className="min-w-0">
          <CardHeader className="flex-row items-center justify-between gap-2">
            <CardTitle className="flex items-center gap-2">
              <Wrench className="h-4 w-4 shrink-0" /> ใบงานของเคสนี้ ({workOrders.length})
            </CardTitle>
            {canManage ? (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => router.push(`/work-orders?case=${caseRow.id}`)}
              >
                <Plus className="h-4 w-4" /> สร้างใบงาน
              </Button>
            ) : null}
          </CardHeader>
          <CardContent>
            {workOrders.length === 0 ? (
              <p className="py-4 text-center text-sm text-muted-foreground">
                ยังไม่มีใบงานสำหรับเคสนี้
              </p>
            ) : (
              <div className="space-y-1.5">
                {workOrders.map((w) => {
                  const s = woStatusMeta(w.status as WorkOrderStatus);
                  return (
                    <Link
                      key={w.id}
                      href={`/work-orders/${w.id}`}
                      className="block rounded-md border border-border px-3 py-2 transition-colors hover:border-primary/50 hover:bg-muted/30 active:bg-muted/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="min-w-0 truncate font-mono text-xs text-muted-foreground">
                          {woCode(w)}
                        </span>
                        <span className="flex shrink-0 flex-wrap justify-end gap-1">
                          {w.chargeable ? (
                            <Badge tone={billingMeta("paid")!.tone}>{billingBadgeText("paid")}</Badge>
                          ) : null}
                          <Badge tone={s.tone}>{s.label}</Badge>
                          {seekingTech(w) ? (
                            <Badge tone={SEEKING.tone}>{SEEKING.label}</Badge>
                          ) : null}
                        </span>
                      </div>
                      <div className="mt-0.5 line-clamp-2 break-words text-sm font-medium">
                        {w.title}
                      </div>
                      <div className="mt-0.5 flex flex-wrap gap-x-3 text-xs text-muted-foreground">
                        {w.technicianName ? (
                          <span className="min-w-0 break-words">
                            ช่าง {w.technicianName}
                            <AcceptMark w={w} named />
                          </span>
                        ) : seekingTech(w) ? (
                          <span className="min-w-0 break-words">
                            {w.status === "declined" ? "ช่างปฏิเสธงาน" : "ยังไม่มีช่าง"}
                            <AcceptMark w={w} named={false} />
                          </span>
                        ) : null}
                        {w.scheduled_start ? (
                          <span className="whitespace-nowrap">
                            นัด {fmtDateTime(w.scheduled_start)}
                          </span>
                        ) : null}
                        {w.completed_at ? (
                          <span className="whitespace-nowrap">เสร็จ {fmtDate(w.completed_at)}</span>
                        ) : null}
                      </div>
                    </Link>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>

        {/* Everyone involved */}
        <Card className="min-w-0">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Users className="h-4 w-4 shrink-0" /> ผู้เกี่ยวข้อง ({people.length})
            </CardTitle>
          </CardHeader>
          <CardContent>
            {people.length === 0 ? (
              <p className="py-4 text-center text-sm text-muted-foreground">
                ยังไม่มีผู้เกี่ยวข้องกับเคสนี้
              </p>
            ) : (
              <div className="space-y-1.5">
                {people.map((p, i) => (
                  <div
                    key={`${p.role}-${p.name}-${i}`}
                    className="flex items-center justify-between gap-2 rounded-md px-1 py-1.5 hover:bg-muted/40"
                  >
                    {/* Wraps, not truncates: the hint after the name is a job
                        code or a phone number, the half worth reading. */}
                    <span className="min-w-0 flex-1 break-words text-sm">
                      {p.name}
                      {p.hint ? (
                        <span className="ml-2 whitespace-nowrap font-mono text-xs text-muted-foreground">
                          {p.hint}
                        </span>
                      ) : null}
                    </span>
                    <Badge tone="primary" className="shrink-0">
                      {p.role}
                    </Badge>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        {quotations}

        {/* Attachments */}
        <Card className="min-w-0 lg:col-span-2">
          <CardHeader className="flex-row items-center justify-between gap-2">
            <CardTitle className="flex items-center gap-2">
              <Paperclip className="h-4 w-4 shrink-0" /> ไฟล์แนบ ({attachments.length})
            </CardTitle>
            {canManage ? (
              <>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => fileRef.current?.click()}
                  disabled={uploading}
                >
                  {uploading ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Plus className="h-4 w-4" />
                  )}
                  {uploading ? "กำลังอัปโหลด…" : "แนบไฟล์"}
                </Button>
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/*,application/pdf"
                  multiple
                  hidden
                  onChange={(e) => uploadFiles(e.target.files)}
                />
              </>
            ) : null}
          </CardHeader>
          <CardContent>
            {attachments.length === 0 ? (
              <p className="py-4 text-center text-sm text-muted-foreground">
                ยังไม่มีไฟล์แนบ — รูปหน้างานหรือหนังสือแจ้งซ่อมแนบไว้ที่นี่ได้
              </p>
            ) : (
              <div className="space-y-1.5">
                {attachments.map((a) => (
                  <div
                    key={a.id}
                    className="group flex items-center gap-2 rounded-md px-1 hover:bg-muted/40"
                  >
                    <FileText className="h-4 w-4 shrink-0 text-muted-foreground" />
                    {/* The padding is the link's, so the line is the target —
                        and the delete button beside it is a full one, so a
                        near miss does not open the file instead. */}
                    <a
                      href={a.url}
                      target="_blank"
                      rel="noreferrer"
                      className="min-w-0 flex-1 truncate rounded-md py-1.5 text-sm hover:text-primary active:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:py-3"
                    >
                      {a.name}
                    </a>
                    {/* row-actions sits on the wrapper: it shows itself when
                        something inside it has the keyboard's focus. */}
                    {canManage ? (
                      <div className="row-actions flex shrink-0">
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          onClick={() => removeAttachment(a)}
                          aria-label={`ลบไฟล์แนบ ${a.name}`}
                          title="ลบไฟล์แนบ"
                          // 32px in a mouse's compact row; the full 44px on touch.
                          className="h-8 w-8 pointer-coarse:h-11 pointer-coarse:w-11"
                        >
                          <Trash2 className="h-4 w-4 text-destructive" />
                        </Button>
                      </div>
                    ) : null}
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
      {changeLog ? <div className="mt-6">{changeLog}</div> : null}
    </div>
  );
}
