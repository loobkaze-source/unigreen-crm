"use client";

import { useMemo, useState, useSyncExternalStore, useTransition } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  CalendarClock,
  CheckCircle2,
  ChevronRight,
  ClipboardList,
  FileBarChart,
  Loader2,
  MapPin,
  Navigation,
  Phone,
  PenLine,
  PlayCircle,
  User,
  ThumbsUp,
  ThumbsDown,
} from "lucide-react";
import type { WorkOrderPriority, WorkOrderStatus, WorkOrderType } from "@/lib/database.types";
import { PageHeader } from "@/components/app/page-header";
import { PushToggle } from "@/components/app/push-toggle";
import { Badge } from "@/components/ui/badge";
import { Chip, ChipRow } from "@/components/ui/chip";
import { EmptyState } from "@/components/ui/empty-state";
import { LinkPending } from "@/components/ui/link-pending";
import { cn } from "@/lib/utils";
import { SiteName } from "@/components/app/site-name";
import { fmtDateTime } from "@/lib/format";
import { statusMeta, priorityMeta, typeLabel, woCode, jobClassesShort } from "../work-orders/constants";
import { createClient } from "@/lib/supabase/client";
import { SignaturePad } from "@/components/app/signature-pad";
import { DeclineDialog } from "@/components/app/decline-dialog";
import { SERVICE_BOARDS } from "@/lib/departments";
import { useStoredChoice } from "@/lib/use-stored-choice";
import {
  acceptWorkOrder,
  saveWorkOrderSignature,
  updateWorkOrderStatus,
} from "../work-orders/actions";

export type Job = {
  id: string;
  number: number | null;
  /** The service-report number, when the job has one — see woCode. */
  report_no: string | null;
  title: string;
  status: WorkOrderStatus;
  type: WorkOrderType;
  priority: WorkOrderPriority;
  job_classes: string[];
  /** สังกัดงาน — the service board the job is filed under (SER, UNG…). */
  board: string | null;
  scheduled_start: string | null;
  scheduled_end: string | null;
  accepted_at: string | null;
  /** เวลาเริ่มงาน on the job's time card; a job cannot close without it. */
  started_at: string | null;
  company: string | null;
  companyPhone: string | null;
  contactName: string | null;
  contactPhone: string | null;
  siteName: string | null;
  address: string | null;
  mapUrl: string | null;
  /** The customer's signature for this job, once there is one. */
  signatureUrl: string | null;
  signedBy: string | null;
  signedAt: string | null;
  /** Who leads the job, when the reader goes on it as ลูกทีม; null = they lead it. */
  ledBy: string | null;
};

const DONE: WorkOrderStatus[] = ["review", "completed", "cancelled"];

/** Filter value for jobs with no board — not a real board key. */
const NO_BOARD = "__none__";
const BOARD_CHOICES: readonly string[] = ["all", ...SERVICE_BOARDS.map((b) => b.value), NO_BOARD];
const boardOf = (j: Job) => j.board ?? NO_BOARD;

/** The three buckets a technician filters by. */
type Cat = "new" | "accepted" | "done";
const catOf = (j: Job): Cat =>
  DONE.includes(j.status) ? "done" : j.accepted_at ? "accepted" : "new";

const CATS: { key: Cat; label: string }[] = [
  { key: "new", label: "งานใหม่" },
  { key: "accepted", label: "รับแล้ว" },
  { key: "done", label: "เสร็จแล้ว" },
];

/** Local midnight boundaries — jobs are scheduled in the technician's own day. */
function dayBounds() {
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  const end = new Date(start);
  end.setDate(end.getDate() + 1);
  return { start, end };
}

/** Wakes the day-key store once a minute so a date flip is noticed. */
function subscribeToDayChange(onChange: () => void) {
  const t = setInterval(onChange, 60_000);
  return () => clearInterval(t);
}

export function MyJobsView({
  jobs,
  doneTotal,
  technicianName,
  linked,
  orgId,
  notice,
}: {
  /** Every unfinished job, then the most recent finished ones (newest first). */
  jobs: Job[];
  /** How many finished jobs there are in all — `jobs` carries only the latest. */
  doneTotal: number;
  technicianName: string | null;
  linked: boolean;
  orgId: string;
  /** Shown above the jobs: the site-duties the technician is on. */
  notice?: React.ReactNode;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [busyId, setBusyId] = useState<string | null>(null);
  /** The job whose customer is signing right now, if any. */
  const [signing, setSigning] = useState<Job | null>(null);
  const [declining, setDeclining] = useState<Job | null>(null);

  /**
   * The drawing goes to storage from the browser, as photos do, and only the
   * path it landed at is sent to the server.
   */
  async function saveSignature(png: Blob, signedBy: string) {
    const job = signing;
    if (!job) return;
    try {
      const rand = Math.random().toString(36).slice(2, 8);
      const path = `${orgId}/${job.id}/signature-${Date.now()}-${rand}.png`;
      const { error } = await createClient()
        .storage.from("wo-photos")
        .upload(path, png, { cacheControl: "3600", upsert: false });
      if (error) return alert(`บันทึกลายเซ็นไม่สำเร็จ: ${error.message}`);
      const res = await saveWorkOrderSignature(job.id, path, signedBy);
      if (!res.ok) return alert(res.error);
      setSigning(null);
      router.refresh();
    } catch (e) {
      // On site data a thrown fetch error is normal life — surface it instead
      // of leaving the pad's save button stuck.
      alert("บันทึกลายเซ็นไม่สำเร็จ: " + (e instanceof Error ? e.message : "ลองใหม่อีกครั้ง"));
    }
  }

  // Which buckets are shown. All on by default; tapping a chip filters it out.
  const [shown, setShown] = useState<Cat[]>(["new", "accepted", "done"]);
  const toggleCat = (c: Cat) =>
    setShown((prev) => (prev.includes(c) ? prev.filter((x) => x !== c) : [...prev, c]));

  // สังกัดงาน — remembered, like the office's lists: a technician mostly
  // works one board.
  const [boardFilter, setBoardFilter] = useStoredChoice<string>(
    "my-jobs.board",
    BOARD_CHOICES,
    "all"
  );
  const boardCounts = useMemo(() => {
    const m = new Map<string, number>();
    for (const j of jobs) m.set(boardOf(j), (m.get(boardOf(j)) ?? 0) + 1);
    return m;
  }, [jobs]);
  // A remembered "ไม่ระบุ" once no such job is left would show an empty
  // page with its chip gone — fall back to everything then.
  const board =
    boardFilter === NO_BOARD && !boardCounts.get(NO_BOARD) ? "all" : boardFilter;
  const onBoard = useMemo(
    () => (board === "all" ? jobs : jobs.filter((j) => boardOf(j) === board)),
    [jobs, board]
  );

  const counts = useMemo(() => {
    const m: Record<Cat, number> = { new: 0, accepted: 0, done: 0 };
    for (const j of onBoard) m[catOf(j)]++;
    // Only the latest finished jobs are loaded; the chip counts them all —
    // when every board is shown, since the total is not split by board.
    if (board === "all") m.done = Math.max(m.done, doneTotal);
    return m;
  }, [onBoard, doneTotal, board]);

  const visible = useMemo(
    () => onBoard.filter((j) => shown.includes(catOf(j))),
    [onBoard, shown]
  );

  // The phone this page lives on stays open overnight: watch for the date
  // flipping so "วันนี้" stops meaning yesterday. Checked once a minute.
  const dayKey = useSyncExternalStore(
    subscribeToDayChange,
    () => new Date().toDateString(),
    () => ""
  );

  const groups = useMemo(() => {
    const { start, end } = dayBounds();
    const open = visible.filter((j) => !DONE.includes(j.status));
    const at = (j: Job) => (j.scheduled_start ? new Date(j.scheduled_start) : null);

    return [
      {
        key: "overdue",
        label: "เลยกำหนด",
        tone: "text-red-600 dark:text-red-400",
        items: open.filter((j) => {
          const d = at(j);
          return d != null && d < start;
        }),
      },
      {
        key: "today",
        label: "วันนี้",
        tone: "text-primary",
        items: open.filter((j) => {
          const d = at(j);
          return d != null && d >= start && d < end;
        }),
      },
      {
        key: "upcoming",
        label: "ถัดไป",
        tone: "text-foreground",
        items: open.filter((j) => {
          const d = at(j);
          return d != null && d >= end;
        }),
      },
      {
        key: "unscheduled",
        label: "ยังไม่ระบุวัน",
        tone: "text-muted-foreground",
        items: open.filter((j) => at(j) == null),
      },
      (() => {
        // Already the most recent ones, newest first (see page.tsx).
        const done = visible.filter((j) => DONE.includes(j.status));
        return {
          key: "done",
          // Say when the list is a sample, or "20" under a chip saying 57
          // reads as a bug.
          label:
            doneTotal > done.length
              ? `เสร็จแล้ว (${done.length} ล่าสุดจาก ${doneTotal})`
              : "เสร็จแล้ว",
          tone: "text-muted-foreground",
          items: done,
        };
      })(),
    ].filter((g) => g.items.length > 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- dayKey re-runs this when the date flips
  }, [visible, dayKey, doneTotal]);

  function run(job: Job, fn: () => Promise<{ ok: boolean; error?: string }>) {
    // One action in flight at a time — tapping a second card used to clear the
    // first card's spinner and reopen it to a double submit.
    if (busyId) return;
    setBusyId(job.id);
    startTransition(async () => {
      const res = await fn();
      setBusyId(null);
      if (!res.ok) alert(res.error);
      else router.refresh();
    });
  }
  const setStatus = (job: Job, status: WorkOrderStatus) =>
    // เริ่มงาน is pressed on site: it writes down the start time as well.
    run(job, () =>
      updateWorkOrderStatus(job.id, status, { stampStart: status === "in_progress" })
    );
  const accept = (job: Job) => run(job, () => acceptWorkOrder(job.id));

  // What is theirs to finish; a job they only help on is the lead's.
  const openCount = jobs.filter((j) => !j.ledBy && !DONE.includes(j.status)).length;

  if (!linked) {
    return (
      <div>
        <PageHeader title="งานของฉัน" />
        <EmptyState
          icon={ClipboardList}
          title="ยังไม่ได้เชื่อมบัญชีกับทะเบียนช่าง"
          description="บัญชีนี้ยังไม่ผูกกับรายชื่อช่าง จึงยังไม่มีงานแสดง — แจ้งแอดมินให้ตรวจว่าบัญชีนี้มีบทบาท Technician แล้วเปิดหน้า กองช่าง > รายชื่อช่าง & ทีม หนึ่งครั้ง ระบบจะเชื่อมให้เอง จากนั้นรีเฟรชหน้านี้"
        />
      </div>
    );
  }

  return (
    <div className="pb-4">
      <PageHeader
        title="งานของฉัน"
        subtitle={
          technicianName
            ? `${technicianName} · ค้างอยู่ ${openCount} งาน`
            : `ค้างอยู่ ${openCount} งาน`
        }
      >
        {/* The week or month's work, to download or print for เบี้ยเลี้ยง.
            The label is one word on a phone, so the button always fits on
            the title's row instead of taking a row of its own above the jobs. */}
        <Link
          href="/my-jobs/report"
          aria-label="รายงานการทำงาน"
          className="inline-flex h-(--control-h) items-center gap-2 whitespace-nowrap rounded-md border border-border bg-card px-3 text-sm font-medium shadow-sm transition-colors hover:bg-muted active:bg-muted/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background"
        >
          <LinkPending>
            <FileBarChart className="h-4 w-4 text-primary" />
          </LinkPending>
          <span className="sm:hidden">รายงาน</span>
          <span className="hidden sm:inline">รายงานการทำงาน</span>
        </Link>
      </PageHeader>

      {/* Until this phone takes notifications; gone once it does. */}
      <PushToggle compact />

      {notice}

      {/* The filters and the list size themselves by the room this column
          has, not by the screen: beside the sidebar a laptop has less of it
          than a tablet does. Only they sit in here — a container holds
          whatever is fixed inside it, and the decline dialog and the
          signature pad below have to cover the whole screen. */}
      <div className="@container">
        {/* One line each under a thumb (they swipe sideways), so the first
            job starts as high up the screen as it can. */}
        <div className="mb-4 flex flex-col gap-2 @4xl:flex-row @4xl:flex-wrap @4xl:items-center @4xl:gap-x-6">
          <ChipRow label="สังกัดงาน">
            {[
              { key: "all", label: "ทั้งหมด", n: jobs.length },
              ...SERVICE_BOARDS.map((b) => ({
                key: b.value as string,
                label: b.label as string,
                n: boardCounts.get(b.value) ?? 0,
              })),
              ...(boardCounts.get(NO_BOARD)
                ? [{ key: NO_BOARD, label: "ไม่ระบุ", n: boardCounts.get(NO_BOARD)! }]
                : []),
            ].map((b) => (
              <Chip
                key={b.key}
                active={board === b.key}
                count={b.n}
                onClick={() => setBoardFilter(b.key)}
              >
                {b.label}
              </Chip>
            ))}
          </ChipRow>

          {/* The buckets: each is a switch of its own, all on to begin with.
              A little tighter sideways under a thumb, so all three — and how
              many new jobs there are — are in sight on a 360px phone without
              swiping. */}
          <ChipRow aria-label="สถานะงาน">
            {CATS.map((c) => (
              <Chip
                key={c.key}
                active={shown.includes(c.key)}
                count={counts[c.key]}
                onClick={() => toggleCat(c.key)}
                className="pointer-coarse:px-3"
              >
                {c.label}
              </Chip>
            ))}
          </ChipRow>
        </div>

        {groups.length === 0 ? (
          <EmptyState
            icon={ClipboardList}
            title={jobs.length === 0 ? "ยังไม่มีงานที่มอบหมาย" : "ไม่มีงานในตัวกรองนี้"}
            description={
              jobs.length === 0
                ? "เมื่อมีการมอบหมายใบสั่งงานให้คุณ งานจะขึ้นที่นี่"
                : "แตะปุ่มด้านบนเพื่อเปิดหมวดที่ถูกกรองออกกลับมา"
            }
          />
        ) : (
          <div className="space-y-6">
            {groups.map((g) => (
              <section key={g.key}>
                <h2 className={cn("mb-2 text-sm font-semibold", g.tone)}>
                  {g.label}
                  <span className="ml-1.5 font-normal text-muted-foreground">
                    ({g.items.length})
                  </span>
                </h2>
                {/* The card is drawn for a phone's width, so a wider column
                    gets more of them side by side rather than wider ones.
                    Cards in a row share its height (see JobCard), so the
                    bottom of each one, where its buttons are, is level. */}
                <div className="grid grid-cols-1 gap-2 @2xl:grid-cols-2 @2xl:gap-3 @6xl:grid-cols-3">
                  {g.items.map((job) => (
                    <JobCard
                      key={job.id}
                      job={job}
                      busy={pending && busyId === job.id}
                      onStatus={(s) => setStatus(job, s)}
                      onAccept={() => accept(job)}
                      onDecline={() => setDeclining(job)}
                      onSign={() => setSigning(job)}
                    />
                  ))}
                </div>
              </section>
            ))}
          </div>
        )}
      </div>

      <DeclineDialog
        job={declining ? { id: declining.id, label: `${woCode(declining)} · ${declining.title}` } : null}
        onClose={() => setDeclining(null)}
        onDeclined={() => {
          setDeclining(null);
          router.refresh();
        }}
      />

      <SignaturePad
        open={signing !== null}
        onClose={() => setSigning(null)}
        onSave={saveSignature}
        subtitle={
          signing
            ? [woCode(signing), signing.title].filter(Boolean).join(" · ")
            : undefined
        }
        defaultName={signing?.contactName ?? ""}
      />
    </div>
  );
}

/** Focus ring for controls inside the job card: inset, because the card clips. */
const RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring";

/**
 * One cell of the card's action strip (นำทาง / โทร / เริ่มงาน). A thumb's
 * height; the cells share the row evenly but none goes narrower than its own
 * label, so "กำลังบันทึก…" stays on one line on the narrowest phone.
 */
const ACTION_CELL = cn(
  "flex min-h-11 flex-1 items-center justify-center gap-1.5 whitespace-nowrap px-2 py-3 text-sm font-medium text-primary transition-colors hover:bg-muted active:bg-border/70 disabled:opacity-50",
  RING
);

function JobCard({
  job,
  busy,
  onStatus,
  onAccept,
  onDecline,
  onSign,
}: {
  job: Job;
  busy: boolean;
  onStatus: (s: WorkOrderStatus) => void;
  onAccept: () => void;
  onDecline: () => void;
  onSign: () => void;
}) {
  const st = statusMeta(job.status);
  const pr = priorityMeta(job.priority);
  const done = DONE.includes(job.status);
  /** On its crew, not leading it: the card opens the job and does nothing else. */
  const helping = job.ledBy !== null;
  const needsAccept = !helping && !done && !job.accepted_at;
  // The person on site beats the company switchboard.
  const callNumber = job.contactPhone ?? job.companyPhone;

  /**
   * A job cannot close unsigned, so the button leads to the signature instead of
   * refusing — the pad is the next thing that has to happen either way, and a
   * dead button on a phone reads as a broken one.
   */
  const signed = !!job.signatureUrl;

  const urgent = job.priority === "urgent";

  return (
    // overflow-hidden keeps the full-bleed buttons inside the rounded corners
    // (which is also why the focus ring of anything that reaches the card's
    // edge is drawn inset);
    // an urgent job carries a red edge so it stands out in a long list.
    // A column, with the link taking the slack: beside a taller card in the
    // same row, the buttons stay at the bottom and the gap above them still
    // opens the job.
    <div
      className={cn(
        "flex min-w-0 flex-col overflow-hidden rounded-lg border border-border bg-card shadow-sm",
        urgent && !done && "border-l-4 border-l-red-500"
      )}
    >
      <Link
        href={`/work-orders/${job.id}`}
        className={cn("block grow p-4 transition-colors hover:bg-muted/50 active:bg-muted", RING)}
      >
        <div className="flex items-start gap-2">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="whitespace-nowrap font-mono text-xs text-muted-foreground">
                {woCode(job)}
              </span>
              {/* "ใหม่" and "รอรับงาน" say the same thing — one badge, so the
                  row stays on one line. */}
              {needsAccept ? (
                <Badge tone="warning">รอรับงาน</Badge>
              ) : (
                <Badge tone={st.tone}>{st.label}</Badge>
              )}
              {helping ? <Badge tone="info">ลูกทีม</Badge> : null}
              {!done && (job.priority === "urgent" || job.priority === "high") ? (
                <Badge tone={pr.tone}>{pr.label}</Badge>
              ) : null}
            </div>
            <div className="mt-1 break-words font-medium leading-snug">{job.title}</div>
            <div className="mt-0.5 break-words text-xs text-muted-foreground">
              {typeLabel(job.type)}
              {job.job_classes.length ? ` · ${jobClassesShort(job.job_classes)}` : ""}
            </div>
            {helping ? (
              <div className="mt-0.5 break-words text-xs text-muted-foreground">
                หัวหน้างาน {job.ledBy}
              </div>
            ) : null}
          </div>
          {/* Spins while the tap that hit it is still fetching the job. */}
          <LinkPending className="mt-1 h-5 w-5 text-primary">
            <ChevronRight className="mt-1 h-5 w-5 shrink-0 text-muted-foreground" />
          </LinkPending>
        </div>

        <div className="mt-3 space-y-1.5 text-sm">
          {/* When to be there is the first thing looked for, so it reads as
              strongly as the title rather than as one more grey line. */}
          {job.scheduled_start ? (
            <div className="flex items-center gap-2 text-muted-foreground">
              <CalendarClock className="h-4 w-4 shrink-0" />
              <span className="whitespace-nowrap font-medium text-foreground">
                {fmtDateTime(job.scheduled_start)}
              </span>
            </div>
          ) : null}
          {/* Shown as plain text, not a tel: link — the whole card is already a
              link to the job, and nesting anchors is invalid. Dialling happens
              from the full-width button below, which is easier to hit anyway.
              The number is a piece of its own: a long name gives way first,
              and only a number too long for the card (two numbers typed
              into the one field) is itself cut, with an ellipsis. */}
          {job.contactName || job.contactPhone ? (
            <div className="flex items-center gap-2 text-muted-foreground">
              <User className="h-4 w-4 shrink-0" />
              <span className="min-w-0 truncate">{job.contactName ?? "ผู้ติดต่อ"}</span>
              {job.contactPhone ? (
                <span className="-ml-1 max-w-[70%] shrink-0 truncate font-medium text-foreground">
                  · {job.contactPhone}
                </span>
              ) : null}
            </div>
          ) : null}
          {job.siteName || job.address ? (
            <div className="flex items-start gap-2 text-muted-foreground">
              <MapPin className="mt-0.5 h-4 w-4 shrink-0" />
              <span className="min-w-0 break-words">
                {job.company ? <span className="text-foreground">{job.company}</span> : null}
                {job.siteName ? <SiteName stored={job.siteName} /> : null}
                {/* Read on site, in daylight: body size, held to two lines so
                    a long address does not push the buttons off the screen. */}
                {job.address ? <span className="line-clamp-2">{job.address}</span> : null}
              </span>
            </div>
          ) : null}
        </div>
      </Link>

      {/* The customer signs the job off here. Not offered before the job has
          been accepted — nobody is standing in front of the customer yet. */}
      {needsAccept || helping ? null : (
        <div className="border-t border-border px-4 py-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-muted-foreground">ลายเซ็นลูกค้า</span>
            {job.signatureUrl ? (
              // A full-height target around two small words: the negative
              // margins take the extra height back, so the row stays a line.
              <button
                type="button"
                onClick={onSign}
                className={cn(
                  "-my-3.5 -mr-2 inline-flex min-h-(--control-h) shrink-0 items-center whitespace-nowrap rounded-md px-2 text-xs font-medium text-primary hover:bg-muted active:bg-border/70",
                  RING
                )}
              >
                เซ็นใหม่
              </button>
            ) : null}
          </div>
          {job.signatureUrl ? (
            <div className="mt-2 flex items-center gap-3">
              <Image
                src={job.signatureUrl}
                alt="ลายเซ็นลูกค้า"
                width={240}
                height={80}
                unoptimized
                className="h-14 w-auto max-w-[50%] shrink-0 rounded border border-border bg-white object-contain"
              />
              <div className="min-w-0 text-xs text-muted-foreground">
                <div className="truncate text-sm text-foreground">{job.signedBy || "—"}</div>
                {job.signedAt ? (
                  <div className="whitespace-nowrap">{fmtDateTime(job.signedAt)}</div>
                ) : null}
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={onSign}
              className={cn(
                "mt-2 flex w-full items-center justify-center gap-1.5 rounded-md border border-dashed border-input py-3 text-sm font-medium text-primary hover:bg-muted active:bg-border/70",
                RING
              )}
            >
              <PenLine className="h-4 w-4" /> ขอลายเซ็นลูกค้า
            </button>
          )}
        </div>
      )}

      {/* Field actions — big tap targets, no page change needed. Skipped
          entirely when there is nothing to put in it, or its top border
          shows up as a second line under the card. */}
      <div
        className={cn(
          "flex items-stretch divide-x divide-border border-t border-border",
          !job.mapUrl && !callNumber && (needsAccept || helping || done || job.status === "in_progress")
            && "hidden"
        )}
      >
        {job.mapUrl ? (
          <a href={job.mapUrl} target="_blank" rel="noreferrer" className={ACTION_CELL}>
            <Navigation className="h-4 w-4 shrink-0" /> นำทาง
          </a>
        ) : null}
        {callNumber ? (
          <a href={`tel:${callNumber}`} className={ACTION_CELL}>
            <Phone className="h-4 w-4 shrink-0" />
            {/* Short, so the row never wraps on a narrow phone. */}
            {job.contactPhone ? "โทร" : "โทรลูกค้า"}
          </a>
        ) : null}
        {!needsAccept && !helping && !done && job.status !== "in_progress" ? (
          <button
            type="button"
            disabled={busy}
            onClick={() => onStatus("in_progress")}
            className={ACTION_CELL}
          >
            {busy ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <PlayCircle className="h-4 w-4" />
            )}
            {busy ? "กำลังบันทึก…" : "เริ่มงาน"}
          </button>
        ) : null}
      </div>

      {/* The answer to a new job gets a row of its own: two real buttons,
          รับงาน the bigger one, rather than two more cells squeezed in beside
          the map and the phone. */}
      {needsAccept ? (
        <div className="flex gap-2 border-t border-border p-3">
          {/* Or turn it down, with a reason (asked for in the dialog). */}
          <button
            type="button"
            disabled={busy}
            onClick={onDecline}
            className={cn(
              "flex flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-md border border-destructive/40 px-2 py-3 text-sm font-medium text-destructive transition-colors hover:bg-destructive/10 active:bg-destructive/20 disabled:opacity-50",
              RING
            )}
          >
            <ThumbsDown className="h-4 w-4" />
            ปฏิเสธ
          </button>
          {/* Acknowledge first — the dispatcher needs to know the job was seen. */}
          <button
            type="button"
            disabled={busy}
            onClick={onAccept}
            className="flex flex-[2] items-center justify-center gap-2 whitespace-nowrap rounded-md bg-primary px-2 py-3 text-base font-semibold text-primary-foreground shadow-sm transition-colors hover:bg-primary/90 active:bg-primary/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card disabled:opacity-50"
          >
            {busy ? (
              <Loader2 className="h-5 w-5 animate-spin" />
            ) : (
              <ThumbsUp className="h-5 w-5" />
            )}
            {busy ? "กำลังบันทึก…" : "รับงาน"}
          </button>
        </div>
      ) : null}

      {/* Closing the job is the last thing that happens on site and the thing a
          thumb is reaching for, so it gets the bottom of the card to itself
          rather than a third of a row shared with the phone. Under the
          signature, because that is the order the two happen in. */}
      {needsAccept || helping || done ? null : signed && !job.started_at ? (
        // Signed but with no start time, which the job's own page takes.
        <Link
          href={`/work-orders/${job.id}#started_at`}
          className="flex w-full items-center justify-center gap-2 border-t border-border bg-slate-600 px-3 py-4 text-base font-semibold text-white transition-colors hover:bg-slate-700 active:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-white"
        >
          <LinkPending className="h-5 w-5">
            <CalendarClock className="h-5 w-5" />
          </LinkPending>
          กรอกเวลาเริ่มงานก่อนปิดงาน
        </Link>
      ) : (
        <button
          type="button"
          disabled={busy}
          onClick={() => (signed ? onStatus("review") : onSign())}
          // Fills deep enough for white on them to be read outdoors. The ring
          // is white because the theme's blue one disappears on the green.
          className={cn(
            "flex w-full items-center justify-center gap-2 border-t border-border px-3 py-4 text-base font-semibold text-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-white disabled:opacity-50",
            signed
              ? "bg-emerald-700 hover:bg-emerald-800 active:bg-emerald-900"
              : "bg-slate-600 hover:bg-slate-700 active:bg-slate-800"
          )}
        >
          {busy ? (
            <Loader2 className="h-5 w-5 animate-spin" />
          ) : signed ? (
            <CheckCircle2 className="h-5 w-5" />
          ) : (
            <PenLine className="h-5 w-5" />
          )}
          {busy ? "กำลังบันทึก…" : signed ? "ปิดงาน" : "ขอลายเซ็นก่อนปิดงาน"}
        </button>
      )}
    </div>
  );
}
