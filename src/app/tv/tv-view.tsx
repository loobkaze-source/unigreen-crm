"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import Image from "next/image";
import {
  AlertTriangle,
  BellRing,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Expand,
  LogOut,
  Pause,
  Play,
  UserSearch,
  WifiOff,
  Trophy,
  type LucideIcon,
} from "lucide-react";
import { bangkokDay, fmtTime } from "@/lib/format";
import { slaMeta, slaState } from "@/lib/sla";
import { textOn } from "@/lib/technician-colors";
import { useNowSeconds } from "@/lib/use-now";
import { cn } from "@/lib/utils";
import type { TvData, TvPerson, TvRank, TvSeek, TvSla, TvTech, TvTechState } from "./load";

/**
 * Everything is laid out for a 1920×1080 stage and the stage is scaled to the
 * screen, so a 4K panel, a full-HD TV and a TV box that calls itself 960×540
 * all show the same picture at the same share of the wall.
 */
const STAGE_W = 1920;
const STAGE_H = 1080;

const POLL_MS = 60_000;
/** Older than this and the screen says so: three reads in a row have failed. */
const STALE_MS = 200_000;
/** Picks up a new version of the app without anyone touching the TV. */
const RELOAD_MS = 6 * 3600_000;
const ALERT_MS = 15_000;

const SLA_ROWS = 7;
const TECH_CELLS = 28;
/** Rows of each list on the first slide. */
const TOP_ROWS = 6;
const LEADERS = 10;
/** Beyond this many pages of one list the rest are only counted. */
const MAX_PAGES = 4;

function subscribeSize(cb: () => void) {
  window.addEventListener("resize", cb);
  return () => window.removeEventListener("resize", cb);
}
const getSize = () => `${window.innerWidth}x${window.innerHeight}`;

type Slide = { key: string; title: string; note?: string; body: React.ReactNode };

export function TvView({ initial, seconds }: { initial: TvData; seconds: number }) {
  const [data, setData] = useState(initial);
  const [link, setLink] = useState<"ok" | "offline" | "signed-out">("ok");
  const [alert, setAlert] = useState<TvData["recentCases"]>([]);
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [controls, setControls] = useState(false);
  const known = useRef(new Set(initial.recentCases.map((c) => c.id)));
  const now = useNowSeconds();
  const size = useSyncExternalStore(subscribeSize, getSize, () => null);

  // --- Live data ------------------------------------------------------------
  const board = initial.board;
  useEffect(() => {
    const opened = Date.now();
    let stop = false;
    let busy = false;
    async function poll() {
      if (busy) return;
      busy = true;
      try {
        const res = await fetch(`/tv/data${board ? `?board=${board}` : ""}`, {
          cache: "no-store",
          signal: AbortSignal.timeout(25_000),
        });
        if (stop) return;
        // Signed out, or the TV password was changed.
        if (res.redirected || res.status === 401) return setLink("signed-out");
        if (!res.ok) throw new Error(String(res.status));
        const next = (await res.json()) as TvData;
        if (stop) return;
        const fresh = next.recentCases.filter((c) => !known.current.has(c.id));
        for (const c of fresh) known.current.add(c.id);
        if (fresh.length) setAlert(fresh);
        setData(next);
        setLink("ok");
        // A reload would drop a screen made full by the button, not by F11.
        if (Date.now() - opened > RELOAD_MS && !document.fullscreenElement) window.location.reload();
      } catch {
        if (!stop) setLink("offline");
      } finally {
        busy = false;
      }
    }
    const t = setInterval(poll, POLL_MS);
    window.addEventListener("online", poll);
    return () => {
      stop = true;
      clearInterval(t);
      window.removeEventListener("online", poll);
    };
  }, [board]);

  useEffect(() => {
    if (!alert.length) return;
    const t = setTimeout(() => setAlert([]), ALERT_MS);
    return () => clearTimeout(t);
  }, [alert]);

  // --- Slides ---------------------------------------------------------------
  const clock = now ?? Date.parse(data.at);
  const slides = useMemo(() => buildSlides(data, clock), [data, clock]);
  const at = index % slides.length;
  const slide = slides[at];

  const count = slides.length;
  const go = useCallback((d: number) => setIndex((i) => ((i % count) + d + count) % count), [count]);
  useEffect(() => {
    if (paused) return;
    const t = setTimeout(() => go(1), seconds * 1000);
    return () => clearTimeout(t);
  }, [at, paused, seconds, go]);

  // --- Controls: a mouse or a remote; hidden again when left alone -----------
  useEffect(() => {
    let t: ReturnType<typeof setTimeout>;
    const show = () => {
      setControls(true);
      clearTimeout(t);
      t = setTimeout(() => setControls(false), 4000);
    };
    const key = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === "ArrowRight") go(1);
      else if (e.key === "ArrowLeft") go(-1);
      // On a focused button Space already presses it.
      else if (e.key === " " && !(e.target instanceof HTMLButtonElement)) setPaused((p) => !p);
      else if (e.key.toLowerCase() === "f") toggleFullscreen();
      else return;
      show();
    };
    window.addEventListener("pointermove", show);
    window.addEventListener("pointerdown", show);
    window.addEventListener("keydown", key);
    return () => {
      clearTimeout(t);
      window.removeEventListener("pointermove", show);
      window.removeEventListener("pointerdown", show);
      window.removeEventListener("keydown", key);
    };
  }, [go]);

  // Keep the panel awake. The lock is dropped whenever the page is hidden.
  useEffect(() => {
    const lock = () => {
      if (document.visibilityState === "visible") navigator.wakeLock?.request("screen").catch(() => {});
    };
    lock();
    document.addEventListener("visibilitychange", lock);
    return () => document.removeEventListener("visibilitychange", lock);
  }, []);

  if (!size || !now) return <div className="dark fixed inset-0 bg-background" />;

  const [w, h] = size.split("x").map(Number);
  const scale = Math.min(w / STAGE_W, h / STAGE_H);
  const stale = now - Date.parse(data.at) > STALE_MS;
  const overdue = data.sla.filter((s) => Date.parse(s.due) < now).length;

  return (
    <div className={cn("dark fixed inset-0 overflow-hidden bg-background text-foreground", !controls && "cursor-none")}>
      <div
        className="absolute left-0 top-0 flex origin-top-left flex-col gap-7 px-14 pb-8 pt-9"
        style={{ width: w / scale, height: h / scale, transform: `scale(${scale})` }}
      >
        <header className="flex shrink-0 items-center gap-8">
          <Image src="/brand/logo-dark.png" alt="Unicloud" width={256} height={80} priority className="h-20 w-auto" />
          <div className="min-w-0 flex-1 border-l-2 border-border pl-8">
            <h1 className="truncate text-5xl font-bold leading-tight">{slide.title}</h1>
            <p className="truncate text-2xl text-muted-foreground">
              {[data.board ? `บอร์ด ${data.board}` : "ทุกบอร์ด", slide.note, data.holiday && `วันหยุด: ${data.holiday}`]
                .filter(Boolean)
                .join(" · ")}
            </p>
          </div>
          {/* The two figures that matter most stay up on every slide but the first, which has them large. */}
          {slide.key !== "overview" ? (
            <div className="flex shrink-0 gap-4">
              <HeadCount icon={AlertTriangle} label="เลย SLA" n={overdue} tone="bg-[#b42324] text-white" />
              <HeadCount icon={UserSearch} label="หาช่าง" n={data.seeking.length} tone="bg-[#fbb315] text-black" />
            </div>
          ) : null}
          <div className="shrink-0 text-right">
            <p className="text-6xl font-bold leading-none tabular-nums">{fmtTime(new Date(now))}</p>
            <p className="mt-2 text-2xl text-muted-foreground">{thaiDay(bangkokDay(new Date(now)))}</p>
          </div>
        </header>

        <main key={slide.key} className="tv-slide min-h-0 flex-1">
          {slide.body}
        </main>

        <footer className="flex h-10 shrink-0 items-center gap-8 text-xl text-muted-foreground">
          <div className="flex flex-1 gap-2" aria-hidden>
            {slides.map((s, i) => (
              <span key={s.key} className={cn("h-2 max-w-32 flex-1 overflow-hidden rounded-full", i === at ? "bg-[#3d4d73]" : "bg-muted")}>
                {i === at ? (
                  <span
                    key={`${s.key}-${paused}`}
                    className="tv-progress block h-full origin-left rounded-full bg-primary-foreground/80"
                    style={{ animationDuration: `${seconds}s`, animationPlayState: paused ? "paused" : "running" }}
                  />
                ) : null}
              </span>
            ))}
          </div>
          {link === "signed-out" ? (
            <Notice icon={AlertTriangle}>ต้องเข้าใหม่ กรุณาโหลดหน้านี้อีกครั้ง</Notice>
          ) : link === "offline" || stale ? (
            <Notice icon={WifiOff}>เชื่อมต่อไม่ได้ ข้อมูลเมื่อ {fmtTime(data.at)} น.</Notice>
          ) : (
            <span className="tabular-nums">อัปเดตล่าสุด {fmtTime(data.at)} น.</span>
          )}
        </footer>

        {alert.length ? (
          <div
            role="status"
            className="tv-alert absolute inset-x-14 top-8 flex h-28 items-center gap-6 rounded-2xl bg-primary px-10 text-white shadow-2xl"
          >
            <BellRing className="h-12 w-12 shrink-0" />
            <p className="min-w-0 flex-1 truncate text-4xl font-semibold">
              {alert.length === 1
                ? `เคสใหม่ ${[alert[0].code, alert[0].site].filter(Boolean).join(" · ")}`
                : `เคสใหม่ ${alert.length} เคส: ${alert.map((c) => c.code).join(", ")}`}
            </p>
          </div>
        ) : null}
      </div>

      {controls ? (
        <div className="absolute bottom-6 left-1/2 flex -translate-x-1/2 items-center gap-1 rounded-full border border-border bg-card p-2 shadow-2xl">
          <Control icon={ChevronLeft} label="สไลด์ก่อนหน้า" onClick={() => go(-1)} />
          <Control
            icon={paused ? Play : Pause}
            label={paused ? "เล่นต่อ" : "หยุดที่สไลด์นี้"}
            onClick={() => setPaused(!paused)}
          />
          <Control icon={ChevronRight} label="สไลด์ถัดไป" onClick={() => go(1)} />
          <Control icon={Expand} label="เต็มจอ" onClick={toggleFullscreen} />
          <Control icon={LogOut} label="กลับไป CRM" onClick={() => window.location.assign("/service-board")} />
        </div>
      ) : null}
    </div>
  );
}

function toggleFullscreen() {
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  else document.documentElement.requestFullscreen?.().catch(() => {});
}

const DAY_NAME = ["วันอาทิตย์", "วันจันทร์", "วันอังคาร", "วันพุธ", "วันพฤหัสบดี", "วันศุกร์", "วันเสาร์"];
const MONTH = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];
const weekday = (day: string) => new Date(`${day}T00:00:00Z`).getUTCDay();
const thaiDay = (day: string) =>
  `${DAY_NAME[weekday(day)]} ${Number(day.slice(8))} ${MONTH[Number(day.slice(5, 7)) - 1]} ${day.slice(0, 4)}`;

/** One list cut into screens; what does not fit in MAX_PAGES is counted, never dropped silently. */
function paged<T>(list: T[], size: number) {
  const pages = Math.min(MAX_PAGES, Math.max(1, Math.ceil(list.length / size)));
  return Array.from({ length: pages }, (_, i) => ({
    rows: list.slice(i * size, (i + 1) * size),
    note: [
      pages > 1 && `หน้า ${i + 1}/${pages}`,
      list.length > pages * size && `แสดง ${pages * size} จาก ${list.length} รายการ`,
    ]
      .filter(Boolean)
      .join(" · "),
  }));
}

function buildSlides(d: TvData, now: number): Slide[] {
  const overdue = d.sla.filter((s) => Date.parse(s.due) < now).length;
  const note = (...parts: string[]) => parts.filter(Boolean).join(" · ");
  // Sorted before it is cut into pages, so the free ones are on the first.
  const techs = [...d.techs].sort((a, b) => TECH_STATE[a.state].rank - TECH_STATE[b.state].rank);
  const free = d.techs.filter((t) => t.state === "free").length;
  return [
    { key: "overview", title: "ภาพรวมงานบริการ", body: <Overview d={d} overdue={overdue} now={now} /> },
    ...paged(d.sla, SLA_ROWS).map((p, i) => ({
      key: `sla-${i}`,
      title: "เคสที่ SLA กำลังนับ",
      note: note(`${d.sla.length} เคส`, `เลยกำหนด ${overdue}`, p.note),
      body: <SlaList rows={p.rows} now={now} />,
    })),
    ...paged(d.seeking, SLA_ROWS).map((p, i) => ({
      key: `seek-${i}`,
      title: "งานที่กำลังหาช่าง",
      note: note(`${d.seeking.length} งานใน 7 วันนี้`, p.note),
      body: <SeekList rows={p.rows} today={d.today} />,
    })),
    {
      key: "leaders",
      title: "ช่างที่ทำงานสำเร็จมากที่สุด",
      note: `${MONTH[Number(d.today.slice(5, 7)) - 1]} ${d.today.slice(0, 4)} · นับทุกคนที่อยู่ในใบงานที่เสร็จหน้างาน`,
      body: <Leaderboard d={d} />,
    },
    ...paged(techs, TECH_CELLS).map((p, i) => ({
      key: `techs-${i}`,
      title: "ช่างที่ว่างและคิววันนี้",
      note: note(`${d.techs.length} คน`, `ว่าง ${free}`, p.note),
      body: <TechGrid rows={p.rows} />,
    })),
  ];
}

// --- Pieces ------------------------------------------------------------------

function Notice({ icon: Icon, children }: { icon: LucideIcon; children: React.ReactNode }) {
  return (
    <span className="flex items-center gap-3 rounded-full bg-[#fbb315] px-5 py-1 font-semibold text-black">
      <Icon className="h-6 w-6" /> {children}
    </span>
  );
}

function Control({ icon: Icon, label, onClick }: { icon: LucideIcon; label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className="flex h-11 w-11 items-center justify-center rounded-full hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <Icon className="h-5 w-5" />
    </button>
  );
}

function HeadCount({ icon: Icon, label, n, tone }: { icon: LucideIcon; label: string; n: number; tone: string }) {
  return (
    <span className={cn("flex items-center gap-3 rounded-2xl px-6 py-3 text-2xl font-semibold", n ? tone : "bg-card")}>
      <Icon className="h-8 w-8" /> {label} <span className="text-5xl font-bold leading-none tabular-nums">{n}</span>
    </span>
  );
}

function Empty({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-6 rounded-2xl bg-card">
      <CheckCircle2 className="h-28 w-28 text-success" />
      <p className="text-5xl font-semibold">{children}</p>
    </div>
  );
}

/** One of the two things this screen is for: the figure, and the rows to act on first. */
function Focus({
  icon: Icon,
  label,
  value,
  sub,
  tone,
  children,
}: {
  icon: LucideIcon;
  label: string;
  value: number;
  sub: string;
  /** The heading's colours while there is something to act on. */
  tone: string;
  children: React.ReactNode;
}) {
  return (
    <section className="flex min-h-0 min-w-0 flex-col overflow-hidden rounded-2xl bg-card">
      <div className={cn("flex shrink-0 items-center gap-6 px-9 py-5", value ? tone : "bg-muted")}>
        <Icon className="h-14 w-14 shrink-0" />
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-4xl font-bold leading-snug">{label}</h2>
          <p className="truncate text-2xl font-medium">{sub}</p>
        </div>
        <p key={value} className="tv-pop text-9xl font-bold leading-none">
          {value.toLocaleString("en-US")}
        </p>
      </div>
      <ul className="grid min-h-0 flex-1 grid-cols-1 px-9 py-2" style={{ gridTemplateRows: `repeat(${TOP_ROWS}, minmax(0, 1fr))` }}>
        {children}
      </ul>
    </section>
  );
}

function FocusRow({ title, sub, children }: { title: string; sub: string; children: React.ReactNode }) {
  return (
    <li className="flex min-h-0 items-center gap-5 border-b border-border last:border-0">
      <div className="min-w-0 flex-1">
        <p className="truncate text-3xl font-semibold leading-snug">{title}</p>
        <p className="truncate text-xl text-muted-foreground">{sub}</p>
      </div>
      {children}
    </li>
  );
}

function Overview({ d, overdue, now }: { d: TvData; overdue: number; now: number }) {
  const late = d.seeking.filter((s) => s.day && s.day < d.today).length;
  const nobody = d.seeking.filter((s) => !s.people.length).length;
  const names = (p: TvPerson[]) => p.map((x) => x.name).join(", ");
  return (
    <div className="grid h-full grid-cols-2 gap-7">
        <Focus
          icon={AlertTriangle}
          label="เลยกำหนด SLA"
          value={overdue}
          sub={`SLA กำลังนับอยู่ทั้งหมด ${d.sla.length} เคส`}
          tone="bg-[#b42324] text-white"
        >
          {d.sla.slice(0, TOP_ROWS).map((r) => (
            <FocusRow
              key={r.id}
              title={r.site ?? r.subject}
              sub={[slaMeta(r.priority)?.short, r.code, names(r.people) || "ยังไม่มีช่าง"].join(" · ")}
            >
              <SlaClock row={r} now={now} small />
            </FocusRow>
          ))}
        </Focus>
        <Focus
          icon={UserSearch}
          label="กำลังหาช่าง"
          value={d.seeking.length}
          sub={[`นัดภายใน 7 วัน`, `ยังไม่มีช่าง ${nobody}`, late && `เลยนัด ${late}`].filter(Boolean).join(" · ")}
          tone="bg-[#fbb315] text-black"
        >
          {d.seeking.slice(0, TOP_ROWS).map((r) => (
            <FocusRow
              key={r.id}
              title={r.site ?? r.title}
              sub={[r.code, r.declined ? "ช่างปฏิเสธ" : r.people.length ? `รอ ${names(r.people)} รับงาน` : "ยังไม่มีช่าง"].join(" · ")}
            >
              <SeekDay row={r} today={d.today} small />
            </FocusRow>
          ))}
        </Focus>
    </div>
  );
}

const ROW = "tv-row flex min-h-0 items-center gap-7 rounded-2xl bg-card px-8";

function People({ people }: { people: TvPerson[] }) {
  if (!people.length) return <span className="text-2xl font-semibold text-warning">ยังไม่มีช่าง</span>;
  const shown = people.slice(0, 2);
  return (
    <span className="flex min-w-0 items-center gap-2">
      {shown.map((p) => (
        <span
          key={p.id}
          className="max-w-40 truncate rounded-full px-4 py-1 text-2xl font-semibold"
          style={{ background: p.color, color: textOn(p.color) }}
        >
          {p.name}
        </span>
      ))}
      {people.length > shown.length ? <span className="text-2xl">+{people.length - shown.length}</span> : null}
    </span>
  );
}

function SlaClock({ row, now, small }: { row: TvSla; now: number; small?: boolean }) {
  const s = slaState({ sla_priority: row.priority, sla_due_at: row.due, status: "open" }, null, now);
  const late = s?.key === "overdue";
  const Icon = late ? AlertTriangle : Clock;
  return (
    <span
      className={cn(
        "flex shrink-0 items-center justify-center gap-3 whitespace-nowrap rounded-xl font-bold tabular-nums",
        small ? "w-[22rem] py-2 text-2xl" : "w-[27rem] py-3 text-3xl",
        late ? "bg-[#b42324] text-white" : s?.tone === "warning" ? "bg-[#fbb315] text-black" : "bg-muted"
      )}
    >
      <Icon className={small ? "h-7 w-7" : "h-8 w-8"} /> {s?.label}
    </span>
  );
}

/** When the job is booked for, as a dispatcher would say it. */
function SeekDay({ row, today, small }: { row: TvSeek; today: string; small?: boolean }) {
  const late = !!row.day && row.day < today;
  const left = row.day ? Math.round((Date.parse(row.day) - Date.parse(today)) / 86_400_000) : null;
  const label =
    left === null
      ? "ยังไม่นัดวัน"
      : left < 0
        ? `เลยนัด ${-left} วัน`
        : left === 0
          ? `วันนี้${row.time ? ` ${row.time}` : ""}`
          : left === 1
            ? "พรุ่งนี้"
            : `อีก ${left} วัน`;
  return (
    <span
      className={cn(
        "shrink-0 whitespace-nowrap rounded-xl text-center font-bold tabular-nums",
        small ? "w-48 py-2 text-2xl" : "w-64 py-3 text-3xl",
        late ? "bg-[#b42324] text-white" : left !== null && left <= 1 ? "bg-[#fbb315] text-black" : "bg-muted"
      )}
    >
      {label}
    </span>
  );
}

function SeekList({ rows, today }: { rows: TvSeek[]; today: string }) {
  if (!rows.length) return <Empty>ทุกงานมีช่างรับแล้ว</Empty>;
  return (
    <ul className="grid h-full grid-cols-1 gap-4" style={{ gridTemplateRows: `repeat(${SLA_ROWS}, minmax(0, 1fr))` }}>
      {rows.map((r, i) => (
        <li key={r.id} className={ROW} style={{ animationDelay: `${i * 60}ms` }}>
          <SeekDay row={r} today={today} />
          <div className="min-w-0 flex-1">
            <p className="truncate text-3xl font-semibold leading-snug">{r.site ?? r.title}</p>
            <p className="truncate text-2xl text-muted-foreground">
              {r.code}
              {r.site ? ` · ${r.title}` : ""}
            </p>
          </div>
          {r.urgent ? (
            <span className="shrink-0 rounded-lg bg-[#b42324] px-4 py-1 text-2xl font-bold text-white">ด่วน</span>
          ) : null}
          <div className="flex w-[27rem] shrink-0 items-center justify-end gap-3 text-2xl font-semibold">
            {r.declined ? (
              <span className="text-warning">ช่างปฏิเสธ หาคนใหม่</span>
            ) : r.people.length ? (
              <>
                <span className="text-muted-foreground">รอรับงาน</span> <People people={r.people} />
              </>
            ) : (
              <People people={[]} />
            )}
          </div>
        </li>
      ))}
    </ul>
  );
}

function Leaderboard({ d }: { d: TvData }) {
  const top = d.leaders.slice(0, LEADERS);
  if (!top.length) return <Empty>ยังไม่มีงานที่เสร็จในเดือนนี้</Empty>;
  return (
    <ol className="grid h-full grid-cols-1 gap-3" style={{ gridTemplateRows: `repeat(${LEADERS}, minmax(0, 1fr))` }}>
      {top.map((t, i) => (
        <LeaderRow key={t.id} t={t} max={top[0].n} delay={i * 70} />
      ))}
    </ol>
  );
}

/** Gold, silver, bronze; the place is always written on it as well. */
const MEDAL: Record<number, string> = {
  1: "bg-[#f5c542] text-black",
  2: "bg-[#cbd5e1] text-black",
  3: "bg-[#c98147] text-black",
};

function LeaderRow({ t, max, delay }: { t: TvRank; max: number; delay: number }) {
  return (
    <li className="tv-row flex min-h-0 items-center gap-6 rounded-2xl bg-card px-6" style={{ animationDelay: `${delay}ms` }}>
      <span
        className={cn(
          "flex h-14 w-14 shrink-0 items-center justify-center rounded-full text-3xl font-bold",
          MEDAL[t.rank] ?? "text-muted-foreground"
        )}
      >
        {t.rank}
      </span>
      <span className="flex w-96 shrink-0 items-center gap-3 text-3xl font-semibold">
        <span className="truncate leading-snug">{t.name}</span>
        {t.rank === 1 ? <Trophy className="h-8 w-8 shrink-0 text-[#f5c542]" /> : null}
      </span>
      <span className="h-5 min-w-0 flex-1">
        <span className="tv-grow-x block h-full rounded-r-md bg-[#338ced]" style={{ width: `${(t.n / max) * 100}%` }} />
      </span>
      <span className="w-32 shrink-0 text-right text-4xl font-bold tabular-nums">
        {t.n} <span className="text-2xl font-medium text-muted-foreground">งาน</span>
      </span>
    </li>
  );
}

function SlaList({ rows, now }: { rows: TvSla[]; now: number }) {
  if (!rows.length) return <Empty>ไม่มีเคสที่ SLA กำลังนับ</Empty>;
  return (
    <ul className="grid h-full grid-cols-1 gap-4" style={{ gridTemplateRows: `repeat(${SLA_ROWS}, minmax(0, 1fr))` }}>
      {rows.map((r, i) => {
        return (
          <li key={r.id} className={ROW} style={{ animationDelay: `${i * 60}ms` }}>
            <span className="w-24 shrink-0 rounded-lg bg-muted py-1 text-center text-2xl font-bold">
              {slaMeta(r.priority)?.short}
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-3xl font-semibold leading-snug">{r.site ?? r.subject}</p>
              <p className="truncate text-2xl text-muted-foreground">
                {r.code}
                {r.site ? ` · ${r.subject}` : ""}
              </p>
            </div>
            <div className="flex w-96 shrink-0 justify-end">
              <People people={r.people} />
            </div>
            <SlaClock row={r} now={now} />
          </li>
        );
      })}
    </ul>
  );
}

const TECH_STATE: Record<TvTechState, { label: string; chip: string; rank: number }> = {
  working: { label: "กำลังทำงาน", chip: "bg-primary text-white", rank: 3 },
  booked: { label: "มีนัดวันนี้", chip: "bg-[#84b9f3] text-black", rank: 2 },
  duty: { label: "Site-Duty", chip: "bg-[#6a4ce2] text-white", rank: 4 },
  activity: { label: "ประชุม/อบรม", chip: "bg-[#6a4ce2] text-white", rank: 5 },
  done: { label: "เสร็จแล้ววันนี้", chip: "bg-[#15803d] text-white", rank: 1 },
  free: { label: "ว่าง", chip: "bg-white text-black", rank: 0 },
  off: { label: "หยุด/ลา", chip: "bg-muted text-muted-foreground", rank: 6 },
};

function TechGrid({ rows }: { rows: TvTech[] }) {
  return (
    <ul className="grid h-full grid-cols-4 grid-rows-7 gap-4">
      {rows.map((t, i) => {
        const s = TECH_STATE[t.state];
        return (
          <li
            key={t.id}
            className={cn("tv-row flex min-h-0 min-w-0 items-center gap-4 rounded-2xl bg-card px-5", t.state === "off" && "opacity-60")}
            style={{ animationDelay: `${i * 20}ms` }}
          >
            <span className="h-14 w-2 shrink-0 rounded-full" style={{ background: t.color }} />
            <div className="min-w-0 flex-1">
              <p className="truncate text-3xl font-semibold leading-snug">{t.name}</p>
              {t.detail ? <p className="truncate text-xl text-muted-foreground">{t.detail}</p> : null}
            </div>
            <span className={cn("shrink-0 whitespace-nowrap rounded-full px-4 py-1 text-xl font-semibold", s.chip)}>
              {s.label}
            </span>
          </li>
        );
      })}
    </ul>
  );
}
