"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check, Copy, ExternalLink, Trash2 } from "lucide-react";
import type { ActionResult } from "@/lib/action-result";
import {
  APPROVAL_STATUS,
  NEXT_STATUS,
  approvalBody,
  approvalSubject,
  approvalTotal,
  gmailCompose,
  nextBatchName,
  type ApprovalItem,
  type ApprovalKind,
  type ApprovalPhoto,
  type ApprovalStatus,
  type EromContact,
  type EromSource,
} from "@/lib/erom-approval";
import { fmtDateTime } from "@/lib/format";
import { photoDataUrl } from "@/lib/image";
import { formatPrice } from "@/lib/utils";
import { SiteName } from "@/components/app/site-name";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { UprightImg } from "@/components/ui/upright-img";
import { createApproval, deleteApproval, saveEromEmail, setApprovalStatus } from "./actions";

export type Candidate = {
  quotationId: string;
  caseId: string;
  caseCode: string;
  quoteNo: string;
  gsdId: string;
  woNo: string;
  station: string;
  description: string;
  amount: number;
  kind: ApprovalKind | null;
  eromId: string | null;
  source: EromSource;
  /** Another quotation has the same WO. */
  repeatedWo: boolean;
};

export type Approval = {
  id: string;
  erom_id: string;
  kind: ApprovalKind;
  batch_name: string;
  subject: string;
  cc: string;
  status: ApprovalStatus;
  sent_at: string | null;
  decided_at: string | null;
  items: (ApprovalItem & { photos: ApprovalPhoto[] })[];
};

const PRESS: Record<ApprovalStatus, string> = {
  draft: "ย้อนเป็นยังไม่ส่ง",
  sent: "ส่งแล้ว",
  approved: "EROM อนุมัติแล้ว",
  rejected: "ไม่อนุมัติ",
};

export function EromApprovalView({
  contacts,
  candidates,
  approvals,
  today,
}: {
  contacts: EromContact[];
  candidates: Candidate[];
  approvals: Approval[];
  today: string;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState("");

  /** Runs one action, shows what went wrong, and reloads what it changed. */
  const run = (action: () => Promise<ActionResult>, done?: () => void) =>
    startTransition(async () => {
      setError("");
      const res = await action();
      if (!res.ok) return setError(res.error);
      done?.();
      router.refresh();
    });

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-semibold">ขออนุมัติ EROM (CE07)</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          รวมงาน WA/WF ที่ไม่เข้าประกันเป็นอีเมลฉบับเดียวต่อ EROM หนึ่งคน แล้วใช้อีเมลที่อนุมัติไปวางบิล
        </p>
      </div>
      {error ? (
        <p role="alert" className="rounded-md border border-destructive/40 px-3 py-2 text-sm text-destructive">
          {error}
        </p>
      ) : null}
      <NewApproval
        contacts={contacts}
        candidates={candidates}
        used={approvals.map((a) => a.batch_name)}
        lastCc={approvals[0]?.cc ?? ""}
        today={today}
        pending={pending}
        run={run}
      />
      <section aria-label="ชุดที่ขออนุมัติ" className="space-y-3">
        <h2 className="font-semibold">ชุดที่ขออนุมัติ ({approvals.length})</h2>
        {approvals.length === 0 ? (
          <p className="text-sm text-muted-foreground">ยังไม่มีชุดที่ขออนุมัติ</p>
        ) : (
          approvals.map((a) => (
            <ApprovalCard
              key={a.id}
              a={a}
              erom={contacts.find((c) => c.id === a.erom_id) ?? null}
              pending={pending}
              run={run}
            />
          ))
        )}
      </section>
      <Contacts contacts={contacts} pending={pending} run={run} />
    </div>
  );
}

/** Own jobs first, then the uncertain, then other engineers'. */
const rank = (c: Candidate, eromId: string) => (c.eromId === eromId ? 0 : c.eromId === null ? 1 : 2);

type Run = (action: () => Promise<ActionResult>, done?: () => void) => void;

function NewApproval({
  contacts,
  candidates,
  used,
  lastCc,
  today,
  pending,
  run,
}: {
  contacts: EromContact[];
  candidates: Candidate[];
  used: string[];
  lastCc: string;
  today: string;
  pending: boolean;
  run: Run;
}) {
  const [eromId, setEromId] = useState("");
  const [kind, setKind] = useState<ApprovalKind>("WF");
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [edits, setEdits] = useState<Record<string, { description?: string; reason?: string }>>({});
  // Null until typed over: until then they follow the choices above them.
  const [subject, setSubject] = useState<string | null>(null);
  const [batch, setBatch] = useState<string | null>(null);
  const [cc, setCc] = useState(lastCc);

  const erom = contacts.find((c) => c.id === eromId) ?? null;
  const [others, setOthers] = useState(false);
  // This engineer's own jobs, then those that name nobody for certain. The
  // rest on request: the match can be wrong, and a person has the last word.
  const shown = useMemo(
    () =>
      candidates
        .filter((c) => others || picked.has(c.quotationId) || c.eromId === eromId || c.eromId === null)
        .sort((a, b) => rank(a, eromId) - rank(b, eromId)),
    [candidates, eromId, others, picked]
  );
  const chosen = shown.filter((c) => picked.has(c.quotationId));
  const subjectNow = subject ?? (erom ? approvalSubject(kind, erom.name) : "");
  const batchNow = batch ?? (erom ? nextBatchName(today, erom.abbr, used) : "");
  const ready = chosen.length > 0 && chosen.every((c) => edits[c.quotationId]?.reason?.trim());

  function chooseErom(id: string) {
    setEromId(id);
    // Jobs ticked for one engineer must not go to another.
    setPicked(new Set());
    setSubject(null);
    setBatch(null);
  }
  function toggle(id: string) {
    const next = new Set(picked);
    if (!next.delete(id)) next.add(id);
    setPicked(next);
  }
  const edit = (id: string, change: { description?: string; reason?: string }) =>
    setEdits((e) => ({ ...e, [id]: { ...e[id], ...change } }));

  return (
    <Card>
      <CardHeader>
        <CardTitle>สร้างชุดใหม่</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {contacts.length === 0 ? (
          <p className="text-sm text-muted-foreground">ยังไม่มีรายชื่อ EROM ในระบบ</p>
        ) : null}
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <Label htmlFor="erom">EROM</Label>
            <Select id="erom" value={eromId} onChange={(e) => chooseErom(e.target.value)}>
              <option value="">— เลือก —</option>
              {contacts.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.abbr} · {c.name} ({candidates.filter((q) => q.eromId === c.id).length} งาน)
                </option>
              ))}
            </Select>
          </div>
          <div>
            <Label htmlFor="kind">ประเภทงานเดิม</Label>
            <Select
              id="kind"
              value={kind}
              onChange={(e) => {
                setKind(e.target.value as ApprovalKind);
                setSubject(null);
              }}
            >
              <option value="WF">WF to SR (CE07)</option>
              <option value="WA">WA to SR (CE07)</option>
            </Select>
          </div>
        </div>

        {erom ? (
          <>
            {shown.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                EROM คนนี้ไม่มีงานรอขออนุมัติ — แสดงเฉพาะเคสของ Shell ที่อยู่ในสถานะ “ทำใบเสนอราคา” และมีใบเสนอราคาแล้ว
              </p>
            ) : (
              <ul className="divide-y divide-border rounded-md border border-border">
                {shown.map((c) => {
                  const on = picked.has(c.quotationId);
                  return (
                    <li key={c.quotationId} className="space-y-2 p-3 text-sm">
                      <label className="flex cursor-pointer items-start gap-3">
                        <input
                          type="checkbox"
                          className="mt-1 h-4 w-4 shrink-0"
                          checked={on}
                          onChange={() => toggle(c.quotationId)}
                        />
                        <span className="min-w-0 flex-1">
                          <SiteName
                            stored={c.station || "ไม่ระบุสถานี"}
                            code={c.gsdId}
                            className="font-medium"
                          />
                          <span className="block text-muted-foreground">
                            {c.quoteNo} · WO {c.woNo || "—"}
                            {c.gsdId.trim() ? "" : " · ไม่มี GSD ID"}
                          </span>
                          <span className="mt-1 flex flex-wrap gap-1">
                            {c.kind ? <Badge>{c.kind}</Badge> : null}
                            {c.repeatedWo ? (
                              <Badge tone="danger">WO นี้มีใบเสนอราคามากกว่า 1 ใบ</Badge>
                            ) : null}
                            {c.eromId && c.eromId !== eromId ? (
                              <Badge tone="danger">
                                จับคู่ไว้กับ {contacts.find((e) => e.id === c.eromId)?.name}
                              </Badge>
                            ) : c.source === "unclear" ? (
                              <Badge tone="warning">ชื่อ EROM ของสถานี เคส และใบเสนอราคาไม่ตรงกัน</Badge>
                            ) : c.source === "none" ? (
                              <Badge tone="warning">ไม่ทราบ EROM — ตรวจก่อนเลือก</Badge>
                            ) : c.source === "quotation" ? (
                              <Badge>สถานีไม่อยู่ในรายชื่อ — ใช้ชื่อ “เรียน” ในใบเสนอราคา</Badge>
                            ) : null}
                          </span>
                        </span>
                        <span className="shrink-0 tabular-nums">{formatPrice(c.amount)}</span>
                      </label>
                      {on ? (
                        <div className="grid gap-2 pl-7 sm:grid-cols-2">
                          <div>
                            <Label htmlFor={`d-${c.quotationId}`}>รายละเอียดใบสั่งงาน</Label>
                            <Textarea
                              id={`d-${c.quotationId}`}
                              rows={3}
                              value={edits[c.quotationId]?.description ?? c.description}
                              onChange={(e) => edit(c.quotationId, { description: e.target.value })}
                            />
                          </div>
                          <div>
                            <Label htmlFor={`r-${c.quotationId}`}>สาเหตุที่ไม่ใช่งานประกัน *</Label>
                            <Textarea
                              id={`r-${c.quotationId}`}
                              rows={3}
                              value={edits[c.quotationId]?.reason ?? ""}
                              onChange={(e) => edit(c.quotationId, { reason: e.target.value })}
                            />
                          </div>
                          <Link
                            href={`/cases/${c.caseId}`}
                            className="text-primary hover:underline"
                            target="_blank"
                          >
                            เปิดเคส {c.caseCode}
                          </Link>
                        </div>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            )}
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={others} onChange={(e) => setOthers(e.target.checked)} />
              แสดงงานของ EROM คนอื่นด้วย
            </label>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <Label htmlFor="subject">หัวข้ออีเมล</Label>
                <Input id="subject" value={subjectNow} onChange={(e) => setSubject(e.target.value)} />
              </div>
              <div>
                <Label htmlFor="batch">ชื่อชุด</Label>
                <Input id="batch" value={batchNow} onChange={(e) => setBatch(e.target.value)} />
              </div>
              <div>
                <Label htmlFor="cc">CC (คั่นด้วย ,)</Label>
                <Input id="cc" value={cc} onChange={(e) => setCc(e.target.value)} />
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm">
                เลือก {chosen.length} WO · รวม{" "}
                <span className="font-semibold tabular-nums">{formatPrice(approvalTotal(chosen))}</span>{" "}
                (ไม่รวม VAT)
              </p>
              <Button
                disabled={pending || !ready}
                onClick={() =>
                  run(
                    () =>
                      createApproval({
                        eromId,
                        kind,
                        batchName: batchNow,
                        subject: subjectNow,
                        cc,
                        items: chosen.map((c) => ({
                          quotationId: c.quotationId,
                          description: edits[c.quotationId]?.description ?? c.description,
                          reason: edits[c.quotationId]?.reason ?? "",
                        })),
                      }),
                    () => chooseErom("")
                  )
                }
              >
                สร้างชุด
              </Button>
            </div>
          </>
        ) : null}
      </CardContent>
    </Card>
  );
}

function ApprovalCard({
  a,
  erom,
  pending,
  run,
}: {
  a: Approval;
  erom: EromContact | null;
  pending: boolean;
  run: Run;
}) {
  const [copied, setCopied] = useState<"" | "busy" | "yes" | "failed">("");
  const [deleting, setDeleting] = useState(false);

  async function copy() {
    setCopied("busy");
    const body = Promise.all(
      a.items.map(async (i) => ({
        ...i,
        photos: await Promise.all(
          i.photos.map(async (p) => ({ heading: p.heading, src: await photoDataUrl(p.url, p.turns) }))
        ),
      }))
    ).then((items) =>
      approvalBody({ kind: a.kind, erom: erom?.name ?? "", batchName: a.batch_name, items })
    );
    try {
      // Handed over as promises: the browser allows a copy only right after the
      // press, and the photos take longer than that to load.
      await navigator.clipboard.write([
        new ClipboardItem({
          "text/html": body.then((b) => new Blob([b.html], { type: "text/html" })),
          "text/plain": body.then((b) => new Blob([b.text], { type: "text/plain" })),
        }),
      ]);
      setCopied("yes");
    } catch {
      setCopied("failed");
    }
  }

  return (
    <Card>
      <CardContent className="space-y-3 pt-4 text-sm">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-semibold">{a.batch_name}</span>
          <Badge
            tone={a.status === "approved" ? "success" : a.status === "sent" ? "warning" : "default"}
          >
            {APPROVAL_STATUS[a.status]}
          </Badge>
          <span className="ml-auto font-medium tabular-nums">
            {a.items.length} WO · {formatPrice(approvalTotal(a.items))}
          </span>
        </div>
        <p className="text-muted-foreground">
          ถึง {erom?.name ?? "—"} {erom?.email ? `<${erom.email}>` : "(ยังไม่มีอีเมล)"}
          {a.sent_at ? ` · ส่ง ${fmtDateTime(a.sent_at)}` : ""}
          {a.decided_at ? ` · ตอบ ${fmtDateTime(a.decided_at)}` : ""}
        </p>
        <details>
          <summary className="cursor-pointer text-primary">ดูรายการ</summary>
          <ul className="mt-2 space-y-2">
            {a.items.map((i, n) => (
              <li key={n}>
                <SiteName stored={i.station_name} code={i.gsd_id} className="font-medium" />
                <span className="block break-words text-muted-foreground">
                  WO {i.wo_no} · {formatPrice(i.amount)} — {i.reason}
                </span>
              </li>
            ))}
          </ul>
        </details>
        {a.status === "draft" ? (
          <div className="space-y-2">
            {a.items.map((i, n) => (
              <div key={n}>
                <p className="text-muted-foreground">
                  รูปในอีเมล · WO {i.wo_no}
                  {i.photos.length ? "" : " — ไม่มีรูปที่อยู่ใต้หัวข้อในใบงาน"}
                </p>
                <div className="mt-1 flex flex-wrap gap-2">
                  {i.photos.map((p) => (
                    <a key={p.url} href={p.url} target="_blank" rel="noopener noreferrer" className="w-28 text-xs">
                      <UprightImg
                        src={p.url}
                        turns={p.turns}
                        maxEdge={400}
                        alt={p.heading}
                        className="h-24 w-28 rounded-md object-cover"
                      />
                      {p.heading}
                    </a>
                  ))}
                </div>
              </div>
            ))}
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="secondary" onClick={copy} disabled={copied === "busy"}>
                {copied === "yes" ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                {copied === "busy" ? "กำลังเตรียมรูป…" : "1. คัดลอกเนื้อหาและรูป"}
              </Button>
              {erom?.email ? (
                <a
                  href={gmailCompose(erom.email, a.cc, a.subject)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border bg-card px-3 text-sm font-medium hover:bg-muted pointer-coarse:h-10"
                >
                  <ExternalLink className="h-4 w-4" /> 2. เปิด Gmail แล้ววาง
                </a>
              ) : (
                <span className="self-center text-destructive">ใส่อีเมลของ EROM ด้านล่างก่อน</span>
              )}
            </div>
            <p role="status" className="text-muted-foreground">
              {copied === "failed"
                ? "คัดลอกไม่สำเร็จ — โหลดรูปไม่ได้หรือเบราว์เซอร์ไม่อนุญาต ลองกดอีกครั้ง"
                : "วางเนื้อหาใน Gmail แนบใบเสนอราคา ตรวจผู้รับแล้วกดส่ง จากนั้นกด “ส่งแล้ว” เคสจะเปลี่ยนเป็น “ขออนุมัติใบเสนอราคา”"}
            </p>
          </div>
        ) : null}
        {a.status === "approved" ? (
          <p className="text-muted-foreground">อนุมัติแล้ว — เปลี่ยนเคสเป็น “วางบิล” ได้ที่หน้าเคส</p>
        ) : a.status === "rejected" ? (
          <p className="text-muted-foreground">
            เคสกลับเป็น “ทำใบเสนอราคา” แล้ว — ลบชุดนี้ก่อนจึงจะขออนุมัติใหม่ได้
          </p>
        ) : null}
        <div className="flex flex-wrap gap-2">
          {NEXT_STATUS[a.status].map((to) => (
            <Button
              key={to}
              size="sm"
              variant={to === "approved" || (a.status === "draft" && to === "sent") ? "primary" : "outline"}
              disabled={pending}
              onClick={() => run(() => setApprovalStatus(a.id, a.status, to))}
            >
              {to === "sent" && a.status !== "draft" ? "ย้อนเป็นรออนุมัติ" : PRESS[to]}
            </Button>
          ))}
          {a.status === "draft" || a.status === "rejected" ? (
            <Button
              size="sm"
              variant={deleting ? "destructive" : "ghost"}
              disabled={pending}
              onBlur={() => setDeleting(false)}
              onClick={() => (deleting ? run(() => deleteApproval(a.id)) : setDeleting(true))}
            >
              <Trash2 className="h-4 w-4" /> {deleting ? "กดอีกครั้งเพื่อลบ" : "ลบชุด"}
            </Button>
          ) : null}
        </div>
      </CardContent>
    </Card>
  );
}

function Contacts({ contacts, pending, run }: { contacts: EromContact[]; pending: boolean; run: Run }) {
  const [typed, setTyped] = useState<Record<string, string>>({});
  if (!contacts.length) return null;
  return (
    <Card>
      <CardHeader>
        <CardTitle>อีเมลของ EROM</CardTitle>
      </CardHeader>
      <CardContent className="space-y-2">
        {contacts.map((c) => {
          const value = typed[c.id] ?? c.email ?? "";
          return (
            <form
              key={c.id}
              className="flex flex-wrap items-center gap-2 text-sm"
              onSubmit={(e) => {
                e.preventDefault();
                run(() => saveEromEmail(c.id, value));
              }}
            >
              <label htmlFor={`e-${c.id}`} className="w-full sm:w-64">
                {c.abbr} · {c.name}
              </label>
              <Input
                id={`e-${c.id}`}
                type="email"
                className="min-w-0 flex-1"
                placeholder="ยังไม่มีอีเมล"
                value={value}
                onChange={(e) => setTyped((t) => ({ ...t, [c.id]: e.target.value }))}
              />
              <Button size="sm" variant="secondary" disabled={pending || value.trim() === (c.email ?? "")}>
                บันทึก
              </Button>
            </form>
          );
        })}
      </CardContent>
    </Card>
  );
}
