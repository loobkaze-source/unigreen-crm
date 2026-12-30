"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { Loader2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DatePicker } from "@/components/ui/date-picker";
import { Label } from "@/components/ui/label";
import { Modal } from "@/components/ui/modal";
import { Select } from "@/components/ui/select";
import { fmtDate } from "@/lib/format";
import { dutyRange } from "@/lib/site-duty";
import { REGIONS } from "@/lib/thai-region";
import { cn } from "@/lib/utils";
import { assignTechnician } from "./actions";
import { loadSuggestions } from "./suggest-actions";
import {
  daysFrom,
  startingFilter,
  suggestTechnicians,
  type SuggestData,
  type SuggestFilter,
  type Suggestion,
} from "./suggest";

const GROUPS = [
  { key: "free", dot: "bg-green-500", title: "ว่าง", none: "ไม่มีช่างว่างตามเงื่อนไขนี้" },
  { key: "booked", dot: "bg-amber-400", title: "มีงานแล้ว", none: "" },
  { key: "out", dot: "bg-red-500", title: "ลา / ไม่พร้อม", none: "" },
] as const;

const FOCUS =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring";

type Props = {
  job: { id: string; code: string; type: string; technicianId: string | null; technicianName?: string };
  onClose: () => void;
  onAssigned: () => void;
};

/** แนะนำช่าง: who is free for this job on a day, and giving it to one of them. */
export function SuggestModal(props: Props) {
  const [data, setData] = useState<SuggestData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const { id } = props.job;

  useEffect(() => {
    let live = true;
    loadSuggestions(id)
      .then((res) => {
        if (!live) return;
        if (res.ok) setData(res.data);
        else setError(res.error);
      })
      .catch(() => {
        if (live) setError("โหลดรายชื่อช่างไม่สำเร็จ — ลองใหม่อีกครั้ง");
      });
    return () => {
      live = false;
    };
  }, [id, attempt]);

  return (
    <Modal open onClose={props.onClose} title="แนะนำช่าง" description={`${props.job.code} · ${props.job.type}`} size="lg">
      {data ? (
        <SuggestList {...props} data={data} />
      ) : error ? (
        <div role="alert" className="space-y-3 py-6 text-center text-sm">
          <p className="text-destructive">{error}</p>
          <Button
            variant="secondary"
            onClick={() => {
              setError(null);
              setAttempt((n) => n + 1);
            }}
          >
            ลองใหม่
          </Button>
        </div>
      ) : (
        <p role="status" className="flex items-center justify-center gap-2 py-10 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" /> กำลังดูคิวช่าง…
        </p>
      )}
    </Modal>
  );
}

export function SuggestList({ job, data, onAssigned }: Props & { data: SuggestData }) {
  const [filter, setFilter] = useState<SuggestFilter>(() => startingFilter(data));
  const [assigning, setAssigning] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const set = (change: Partial<SuggestFilter>) => setFilter((f) => ({ ...f, ...change }));

  const all = useMemo(() => suggestTechnicians(data, filter), [data, filter]);
  const shown = all.filter((s) => s.inZone);
  const outside = all.filter((s) => !s.inZone && s.group === "free").length;

  /** What can be asked for: whatever somebody on the roster has. */
  const options = useMemo(() => {
    const held = (pick: (t: SuggestData["technicians"][number]) => string[]) =>
      [...new Set(data.technicians.flatMap(pick))].sort((a, b) => a.localeCompare(b, "th"));
    return { skills: held((t) => t.skills), certs: held((t) => t.certs) };
  }, [data]);

  const days = daysFrom(filter.date, data.job.days);
  const holidays = data.holidays.filter((h) => h.days.from <= days.to && days.from <= h.days.to);
  const jobDays = data.job.days;
  const appointment = jobDays && dutyRange(jobDays.from, jobDays.to);
  const past = !!jobDays && jobDays.to < data.today;
  // Picking someone never moves the appointment, so a list for another day says so.
  const otherDay = !!jobDays && (filter.date < jobDays.from || filter.date > jobDays.to);

  function pick(s: Suggestion) {
    const who = s.nickname ? `${s.name} (${s.nickname})` : s.name;
    const lines = [
      `มอบหมาย ${job.code} ให้ ${who}?`,
      s.booked.length ? `วันนั้นมีงานแล้ว: ${s.booked.join(", ")}` : "",
      job.technicianId ? `${job.technicianName ?? "ช่างคนเดิม"} จะถูกเอาออกจากงานนี้` : "",
      otherDay
        ? `วันนัดในใบงานยังเป็น ${appointment}${past ? " (เลยมาแล้ว)" : ""} — ถ้าจะเปลี่ยนวัน ให้กดแก้ไขใบงาน`
        : !jobDays
          ? "ใบงานนี้ยังไม่มีวันนัด"
          : "",
      "ระบบจะแจ้งเตือนช่างที่เกี่ยวข้องทันที",
    ].filter(Boolean);
    if (!confirm(lines.join("\n"))) return;
    setError(null);
    setAssigning(s.id);
    startTransition(async () => {
      try {
        const res = await assignTechnician(job.id, s.id, job.technicianId);
        if (res.ok) onAssigned();
        else setError(res.error);
      } catch {
        setError("มอบหมายงานไม่สำเร็จ — ตรวจสอบใบงานก่อนลองใหม่");
      }
    });
  }

  return (
    <div className="space-y-4">
      {/* Looking for someone, not filling a form in: the attribute keeps the
          dialog from asking about unsaved changes on the way out. */}
      <div data-combobox-search className="space-y-3">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="min-w-0">
            <Label htmlFor="suggest-date">วันที่</Label>
            <DatePicker
              id="suggest-date"
              withTime={false}
              value={filter.date}
              onChange={(v) => set({ date: v.slice(0, 10) < data.today ? data.today : v.slice(0, 10) })}
            />
          </div>
          <div className="min-w-0">
            <Label htmlFor="suggest-zone">เขต</Label>
            <Select id="suggest-zone" value={filter.zone} onChange={(e) => set({ zone: e.target.value })}>
              <option value="">ทุกเขต</option>
              {REGIONS.map((r) => (
                <option key={r.value} value={r.value}>
                  {r.label}
                </option>
              ))}
            </Select>
          </div>
          <div className="min-w-0">
            <Label htmlFor="suggest-need">ต้องการ</Label>
            <Select
              id="suggest-need"
              value=""
              onChange={(e) => e.target.value && set({ needs: [...filter.needs, e.target.value] })}
            >
              <option value="">+ เพิ่มทักษะ / ใบเซอร์</option>
              {(["skills", "certs"] as const).map((k) => (
                <optgroup key={k} label={k === "skills" ? "ทักษะ" : "ใบเซอร์"}>
                  {options[k]
                    .filter((o) => !filter.needs.includes(o))
                    .map((o) => (
                      <option key={o} value={o}>
                        {o}
                      </option>
                    ))}
                </optgroup>
              ))}
            </Select>
          </div>
        </div>
        {filter.needs.length ? (
          <div className="flex flex-wrap gap-2">
            {filter.needs.map((n) => (
              <button
                key={n}
                type="button"
                onClick={() => set({ needs: filter.needs.filter((x) => x !== n) })}
                aria-label={`เอา ${n} ออก`}
                className={cn(
                  "inline-flex min-h-8 items-center gap-1 rounded-full bg-accent px-3 text-xs font-medium text-accent-foreground hover:opacity-80 pointer-coarse:min-h-11",
                  FOCUS
                )}
              >
                {n} <X className="h-3.5 w-3.5" />
              </button>
            ))}
          </div>
        ) : null}
      </div>

      {otherDay || !jobDays || !data.job.region || holidays.length ? (
        <ul className="space-y-1 rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
          {holidays.length ? <li>วันที่เลือกตรงกับวันหยุดบริษัท: {holidays.map((h) => h.label).join(", ")}</li> : null}
          {otherDay ? (
            <li>
              วันนัดในใบงานคือ {appointment}
              {past ? " ซึ่งเลยมาแล้ว" : ""} แต่กำลังดูคิววันที่ {fmtDate(filter.date)} — การเลือกช่างไม่เปลี่ยนวันนัด
            </li>
          ) : null}
          {!jobDays ? <li>ใบงานยังไม่มีวันนัด — กำลังดูคิววันที่ {fmtDate(filter.date)}</li> : null}
          {!data.job.region ? <li>ไม่รู้จังหวัดของไซต์นี้ จึงยังไม่ได้เลือกเขตให้</li> : null}
        </ul>
      ) : null}

      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}

      {GROUPS.map((g) => {
        const list = shown.filter((s) => s.group === g.key);
        if (!list.length && !g.none) return null;
        return (
          <section key={g.key} aria-label={g.title}>
            <h3 className="mb-1.5 flex items-center gap-2 text-sm font-semibold">
              <span className={cn("h-3 w-3 shrink-0 rounded-full", g.dot)} aria-hidden />
              {g.title} ({list.length})
            </h3>
            {list.length ? (
              <ul className="divide-y divide-border overflow-hidden rounded-md border border-border">
                {list.map((s) => (
                  <li key={s.id}>
                    <Row
                      s={s}
                      type={job.type}
                      busy={pending && assigning === s.id}
                      disabled={pending}
                      onPick={g.key === "out" ? undefined : () => pick(s)}
                    />
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">{g.none}</p>
            )}
            {g.key === "free" && outside ? (
              <button
                type="button"
                onClick={() => set({ zone: "" })}
                className={cn("mt-1.5 rounded text-sm text-primary hover:underline pointer-coarse:min-h-11", FOCUS)}
              >
                มีช่างว่างนอกเขตหรือยังไม่ระบุเขตอีก {outside} คน — ดูทุกเขต
              </button>
            ) : null}
          </section>
        );
      })}
    </div>
  );
}

function Row({
  s,
  type,
  busy,
  disabled,
  onPick,
}: {
  s: Suggestion;
  type: string;
  busy: boolean;
  disabled: boolean;
  /** Left out for someone who cannot be sent. */
  onPick?: () => void;
}) {
  const why = [...s.out, ...s.booked];
  const body = (
    <>
      <span
        className="mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full bg-muted-foreground"
        style={s.color ? { backgroundColor: s.color } : undefined}
        aria-hidden
      />
      <span className="min-w-0 flex-1">
        <span className="block break-words text-sm">
          <span className="font-medium">{s.nickname || s.name}</span>
          {s.nickname ? <span className="text-muted-foreground"> {s.name}</span> : null}
        </span>
        <span className="mt-0.5 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
          {s.standby ? <span className="font-medium text-teal-700 dark:text-teal-400">Stand by</span> : null}
          <span>{s.zones.join(", ") || "ยังไม่ระบุเขต"}</span>
          {s.has.map((h) => (
            <span
              key={h.need}
              className={h.ok ? "text-green-700 dark:text-green-400" : undefined}
              title={h.ok ? undefined : "ไม่มีในประวัติช่าง"}
            >
              {h.need} {h.ok ? "✓" : "—"}
            </span>
          ))}
          {s.done ? <span>เคยทำ {type} {s.done} งาน</span> : null}
          {s.open ? <span>งานในมือ {s.open}</span> : null}
        </span>
        {why.map((w) => (
          <span key={w} className="mt-0.5 block break-words text-xs">
            {w}
          </span>
        ))}
      </span>
    </>
  );
  if (!onPick) return <div className="flex items-start gap-2.5 px-3 py-2.5 opacity-75">{body}</div>;
  return (
    <button
      type="button"
      onClick={onPick}
      disabled={disabled}
      className={cn(
        "flex w-full items-start gap-2.5 px-3 py-2.5 text-left transition-colors hover:bg-muted active:bg-border/70 disabled:opacity-60",
        FOCUS
      )}
    >
      {body}
      <span className="flex shrink-0 items-center gap-1 self-center text-sm font-medium text-primary">
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
        เลือก
      </span>
    </button>
  );
}
