"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { ExternalLink, X } from "lucide-react";
import { PageHeader } from "@/components/app/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Chip, ChipRow } from "@/components/ui/chip";
import { Combobox } from "@/components/ui/combobox";
import { assetCode } from "@/lib/asset";
import { CASE_NATURES, type CaseNature } from "@/lib/case-nature";
import { PERIODS, periodRange, type PeriodKey } from "@/lib/overview-period";
import { dmy } from "@/lib/report-period";
import { regionLabel, regionOf, type Region } from "@/lib/thai-region";
import { cn } from "@/lib/utils";
import { SitesTabs } from "../sites-tabs";
import type { RepairCase, RepairCompany, RepairMachine, RepairSite } from "./load";

/** The blue of the Service Board's ภาพรวม. One measure, so one colour. */
const BAR = "bg-[#257de0] dark:bg-[#338ced]";

const TOP = 10;
/** What ดูเพิ่ม opens up to; past this the rows are all ones and twos. */
const MORE = 50;

/** A case that names no machine, or a machine whose record has no kind. */
const NONE = "none";
const NONE_LABEL = "ไม่ระบุอุปกรณ์";

/** A case with no customer, or whose site's address names no province. */
const UNKNOWN = "unknown";
const companyKey = (c: RepairCase) => c.companyId ?? UNKNOWN;
const provinceKey = (c: RepairCase) => c.province ?? UNKNOWN;
const regionKey = (c: RepairCase): string => regionOf(c.province) ?? UNKNOWN;

const nf = new Intl.NumberFormat("en-US");

type Row = { key: string; label: string; sub?: string; note?: string; n: number; href?: string };

/** How many cases hold each key. A case counts once per key it has. */
function count(cases: RepairCase[], keys: (c: RepairCase) => Iterable<string>) {
  const m = new Map<string, number>();
  for (const c of cases) for (const k of new Set(keys(c))) m.set(k, (m.get(k) ?? 0) + 1);
  return m;
}
const ranked = (rows: Row[]) =>
  rows.sort((a, b) => b.n - a.n || a.label.localeCompare(b.label, "th"));

export function RepairsView({
  cases,
  machines,
  sites,
  companies,
  today,
}: {
  cases: RepairCase[];
  machines: RepairMachine[];
  sites: RepairSite[];
  companies: RepairCompany[];
  /** The Bangkok day the page was made, YYYY-MM-DD. */
  today: string;
}) {
  const [period, setPeriod] = useState<PeriodKey>("12m");
  const [nature, setNature] = useState<CaseNature | "all">("repair");
  /** "" is every one of them. */
  const [company, setCompany] = useState("");
  const [region, setRegion] = useState("");
  const [province, setProvince] = useState("");
  const [site, setSite] = useState<string | null>(null);
  const [kind, setKind] = useState<string | null>(null);

  const span = useMemo(() => periodRange(period, today), [period, today]);
  const machineById = useMemo(() => new Map(machines.map((m) => [m.id, m])), [machines]);
  const siteName = useMemo(() => new Map(sites.map((s) => [s.id, s.name])), [sites]);

  const dated = useMemo(
    () => cases.filter((c) => !span || (c.day >= span.from && c.day <= span.to)),
    [cases, span]
  );
  const scoped = useMemo(
    () =>
      dated.filter(
        (c) =>
          (!company || companyKey(c) === company) &&
          (!region || regionKey(c) === region) &&
          (!province || provinceKey(c) === province)
      ),
    [dated, company, region, province]
  );
  const base = useMemo(
    () => scoped.filter((c) => nature === "all" || c.nature === nature),
    [scoped, nature]
  );

  // Each list is counted under the other filters but not its own, so a number
  // beside a name is what picking it will show. The choice itself stays listed
  // when they leave it nothing.
  const options = useMemo(() => {
    const ofNature = dated.filter((c) => nature === "all" || c.nature === nature);
    const build = (
      from: RepairCase[],
      key: (c: RepairCase) => string,
      chosen: string,
      none: string,
      name: (k: string) => string,
      extra?: (k: string) => string
    ) => {
      const n = count(from, (c) => [key(c)]);
      if (chosen && !n.has(chosen)) n.set(chosen, 0);
      return [...n]
        .map(([value, cases]) => ({
          value,
          cases,
          label: value === UNKNOWN ? none : name(value),
          hint: [extra?.(value), `${nf.format(cases)} เคส`].filter(Boolean).join(" · "),
        }))
        .sort(
          (a, b) =>
            Number(a.value === UNKNOWN) - Number(b.value === UNKNOWN) ||
            b.cases - a.cases ||
            a.label.localeCompare(b.label, "th")
        );
    };
    const ofCompany = ofNature.filter((c) => !company || companyKey(c) === company);
    const byId = new Map(companies.map((c) => [c.id, c]));
    return {
      companies: build(
        ofNature.filter(
          (c) => (!region || regionKey(c) === region) && (!province || provinceKey(c) === province)
        ),
        companyKey,
        company,
        "ไม่ระบุลูกค้า",
        (k) => byId.get(k)?.name ?? "—",
        // The tag is how people say it: Shell, BCP. The list is searched by it.
        (k) => byId.get(k)?.tags.join(", ") ?? ""
      ),
      // Not counted under the province: picking a region lets go of it.
      regions: build(ofCompany, regionKey, region, "ไม่ระบุภาค", (k) => regionLabel(k as Region)),
      provinces: build(
        ofCompany.filter((c) => !region || regionKey(c) === region),
        provinceKey,
        province,
        "ไม่ระบุจังหวัด",
        (k) => k
      ),
    };
  }, [dated, nature, company, region, province, companies]);

  // A site picked under one customer or area may not be in the next.
  const pickCompany = (v: string) => {
    setCompany(v);
    setSite(null);
  };
  const pickRegion = (v: string) => {
    setRegion(v);
    setProvince("");
    setSite(null);
  };
  const pickProvince = (v: string) => {
    setProvince(v);
    setSite(null);
  };

  const rank = useMemo(() => {
    const kindsOf = (c: RepairCase) =>
      c.machineIds.length ? c.machineIds.map((id) => machineById.get(id)?.kind ?? NONE) : [NONE];

    const bySite = (from: RepairCase[]): Row[] =>
      ranked(
        [...count(from, (c) => (c.siteId ? [c.siteId] : []))].map(([key, n]) => ({
          key,
          label: siteName.get(key) ?? "—",
          n,
        }))
      );
    const byKind = (from: RepairCase[]): Row[] => {
      const units = new Map<string, Set<string>>();
      for (const c of from)
        for (const id of c.machineIds) {
          const k = machineById.get(id)?.kind ?? NONE;
          units.set(k, (units.get(k) ?? new Set()).add(id));
        }
      const all = ranked(
        [...count(from, kindsOf)].map(([key, n]) => ({
          key,
          label: key === NONE ? NONE_LABEL : key,
          note: key === NONE ? "" : `${nf.format(units.get(key)?.size ?? 0)} เครื่อง`,
          n,
        }))
      );
      // Not a kind of machine, so never first among them; but never dropped.
      return [...all.filter((r) => r.key !== NONE), ...all.filter((r) => r.key === NONE)];
    };
    const byMachine = (from: RepairCase[], only: string | null): Row[] =>
      ranked(
        [...count(from, (c) => c.machineIds)].flatMap(([key, n]) => {
          const m = machineById.get(key);
          if (!m || (only && (m.kind ?? NONE) !== only)) return [];
          return {
            key,
            label: `${assetCode(m.code)} · ${m.kind ?? m.name}${m.serial ? ` · ${m.serial}` : ""}`,
            sub: m.site ?? "ไม่ระบุไซต์",
            href: `/assets/${key}`,
            n,
          };
        })
      );
    return { kindsOf, bySite, byKind, byMachine };
  }, [machineById, siteName]);

  // Each ranking leaves out its own choice, so it stays a full list to compare
  // against and to pick again from.
  const shown = useMemo(() => {
    const atSite = site ? base.filter((c) => c.siteId === site) : base;
    const ofKind = (from: RepairCase[]) => (kind ? from.filter((c) => rank.kindsOf(c).includes(kind)) : from);
    return {
      sites: rank.bySite(ofKind(base)),
      kinds: rank.byKind(atSite),
      machines: rank.byMachine(ofKind(atSite), kind),
    };
  }, [base, site, kind, rank]);

  // The answers at the top follow the filters, not what is picked below.
  const top = useMemo(
    () => ({
      sites: rank.bySite(base),
      kinds: rank.byKind(base).filter((r) => r.key !== NONE),
      machines: rank.byMachine(base, null),
      unnamed: base.filter((c) => !c.machineIds.length).length,
    }),
    [base, rank]
  );

  const natureCount = (v: CaseNature) => scoped.filter((c) => c.nature === v).length;
  const kindLabel = kind === NONE ? NONE_LABEL : kind;
  const picked = [site ? siteName.get(site) : null, kindLabel].filter(Boolean).join(" · ");

  return (
    <div>
      <PageHeader title="ไซต์งาน" subtitle="ไซต์ไหนแจ้งซ่อมบ่อยที่สุด และอุปกรณ์ตัวไหนเสียมากที่สุด" />
      <SitesTabs current="dashboard" />

      <div className="mb-4 space-y-2">
        <ChipRow label="ช่วงเวลา">
          {PERIODS.map((p) => (
            <Chip key={p.value} active={period === p.value} onClick={() => setPeriod(p.value)}>
              {p.label}
            </Chip>
          ))}
        </ChipRow>
        <ChipRow label="ลักษณะงาน">
          {CASE_NATURES.map((n) => (
            <Chip
              key={n.value}
              active={nature === n.value}
              count={natureCount(n.value)}
              onClick={() => setNature(n.value)}
            >
              {n.label}
            </Chip>
          ))}
          <Chip active={nature === "all"} count={scoped.length} onClick={() => setNature("all")}>
            ทุกงาน
          </Chip>
        </ChipRow>
        <div className="grid grid-cols-1 gap-2 pt-1 sm:flex sm:flex-wrap sm:items-center">
          <Combobox
            aria-label="ลูกค้า"
            className="min-w-0 sm:w-80"
            value={company}
            onChange={pickCompany}
            placeholder="ลูกค้าทั้งหมด"
            options={options.companies}
          />
          <Combobox
            aria-label="ภาค"
            className="min-w-0 sm:w-64"
            value={region}
            onChange={pickRegion}
            placeholder="ทุกภาค"
            options={options.regions}
          />
          <Combobox
            aria-label="จังหวัด"
            className="min-w-0 sm:w-56"
            value={province}
            onChange={pickProvince}
            placeholder="ทุกจังหวัด"
            options={options.provinces}
          />
          {company || region || province ? (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                pickCompany("");
                pickRegion("");
              }}
            >
              <X className="h-4 w-4" /> ล้างตัวกรอง
            </Button>
          ) : null}
        </div>
      </div>

      <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Stat
          label="จำนวนเคส"
          value={nf.format(base.length)}
          note={`จาก ${nf.format(top.sites.length)} ไซต์ · ${span ? `${dmy(span.from)} ถึง ${dmy(span.to)}` : "ตั้งแต่เริ่มมีข้อมูล"}`}
        />
        <Leader label="ไซต์ที่มีเคสมากที่สุด" rows={top.sites} />
        <Leader label="ชนิดอุปกรณ์ที่มีเคสมากที่สุด" rows={top.kinds} />
        <Leader label="เครื่องที่มีเคสซ้ำมากที่สุด" rows={top.machines} />
      </div>

      {top.unnamed ? (
        <p className="mb-4 rounded-md bg-muted/60 px-3 py-2 text-sm">
          <b className="font-semibold">
            {nf.format(top.unnamed)} จาก {nf.format(base.length)} เคส
          </b>{" "}
          ไม่ได้ระบุอุปกรณ์ จึงนับได้เฉพาะในอันดับไซต์ อันดับอุปกรณ์จะแม่นขึ้นเมื่อเลือกอุปกรณ์ในเคสหรือใบงาน
        </p>
      ) : null}

      {picked ? (
        <div className="mb-4 flex flex-wrap items-center gap-2 text-sm">
          <span className="min-w-0 break-words">
            กำลังดูเฉพาะ <b className="font-semibold">{picked}</b>
          </span>
          {site ? (
            <Link
              href={`/sites/${site}`}
              className="inline-flex items-center gap-1 rounded-sm text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:min-h-11"
            >
              <ExternalLink className="h-3.5 w-3.5" /> เปิดหน้าไซต์
            </Link>
          ) : null}
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setSite(null);
              setKind(null);
            }}
          >
            <X className="h-4 w-4" /> ล้างที่เลือก
          </Button>
        </div>
      ) : null}

      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
        <Ranking
          title={kind ? `ไซต์ที่มีเคสมากที่สุด: ${kindLabel}` : "ไซต์ที่มีเคสมากที่สุด"}
          hint="กดที่ไซต์เพื่อดูว่าอะไรเสียที่ไซต์นั้น"
          rows={shown.sites}
          selected={site}
          onPick={(k) => setSite(k === site ? null : k)}
        />
        <Ranking
          title={site ? "ชนิดอุปกรณ์ที่มีเคส: เฉพาะไซต์ที่เลือก" : "ชนิดอุปกรณ์ที่มีเคสมากที่สุด"}
          hint="กดที่ชนิดเพื่อดูว่าเสียที่ไซต์ไหน"
          rows={shown.kinds}
          selected={kind}
          onPick={(k) => setKind(k === kind ? null : k)}
        />
        <Ranking
          className="lg:col-span-2"
          title="เครื่องที่มีเคสซ้ำมากที่สุด"
          hint="กดที่เครื่องเพื่อเปิดประวัติของเครื่องนั้น"
          rows={shown.machines}
        />
      </div>

      <p className="mt-3 text-xs text-muted-foreground">
        นับเป็นจำนวนเคส เคสที่มีหลายอุปกรณ์นับให้ทุกอุปกรณ์ในเคสนั้น · ลักษณะงานอ่านจากหัวข้อเคสและประเภทของใบงาน
        เคสที่บอกไม่ได้ชัดเจนนับเป็นแจ้งซ่อม ·
        ภาคและจังหวัดอ่านจากที่อยู่ของไซต์งาน
      </p>
    </div>
  );
}

function Stat({ label, value, note, small }: { label: string; value: string; note: string; small?: boolean }) {
  return (
    <Card className="min-w-0 p-4">
      <div className="text-xs font-medium text-muted-foreground">{label}</div>
      <div
        className={cn("mt-1 font-semibold", small ? "line-clamp-2 break-words text-base" : "text-3xl")}
        title={small ? value : undefined}
      >
        {value}
      </div>
      <div className="mt-1 text-xs text-muted-foreground">{note}</div>
    </Card>
  );
}

/** Who is first, and with how many. A tie is said, not settled by the alphabet. */
function Leader({ label, rows }: { label: string; rows: Row[] }) {
  const first = rows[0];
  if (!first) return <Stat label={label} value="—" note="ไม่มีข้อมูลในช่วงนี้" small />;
  const tied = rows.filter((r) => r.n === first.n).length - 1;
  const note = [
    `${nf.format(first.n)} เคส`,
    tied ? `เท่ากันอีก ${nf.format(tied)} รายการ` : first.note || first.sub,
  ]
    .filter(Boolean)
    .join(" · ");
  return <Stat label={label} value={first.label} note={note} small />;
}

/** On a phone the bar takes a line of its own, under the name and the figure. */
const ROW =
  "grid w-full grid-cols-[1.5rem_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 rounded-md px-2 py-1.5 text-left text-sm sm:grid-cols-[1.5rem_minmax(0,15rem)_minmax(0,1fr)_auto]";
const PRESSABLE =
  "transition-colors hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:min-h-11";

/** Ranked bars: rows that filter (`onPick`), or rows that open a record (`href`). */
function Ranking({
  title,
  hint,
  rows,
  selected = null,
  onPick,
  className,
}: {
  title: string;
  hint: string;
  rows: Row[];
  selected?: string | null;
  onPick?: (key: string) => void;
  className?: string;
}) {
  const [more, setMore] = useState(false);
  const max = Math.max(1, ...rows.map((r) => r.n));
  const list = rows.slice(0, more ? MORE : TOP);
  // The two that must stay in sight wherever they rank: the choice, and the
  // cases that name no machine.
  const kept = rows.filter((r) => (r.key === selected || r.key === NONE) && !list.includes(r));
  const reach = Math.min(rows.length, MORE);

  return (
    <Card className={cn("min-w-0", className)}>
      <CardHeader>
        <CardTitle className="break-words">{title}</CardTitle>
        <span className="text-xs text-muted-foreground">{hint}</span>
      </CardHeader>
      <CardContent>
        {rows.length ? (
          <ol className="-mx-2">
            {[...list, ...kept].map((r) => {
              const body = (
                <>
                  <span className="text-right text-xs tabular-nums text-muted-foreground">
                    {r.key === NONE ? "" : rows.indexOf(r) + 1}
                  </span>
                  <span className="min-w-0" title={[r.label, r.sub].filter(Boolean).join("\n")}>
                    <span className="block truncate">{r.label}</span>
                    {r.sub ? <span className="block truncate text-xs text-muted-foreground">{r.sub}</span> : null}
                  </span>
                  <span className="max-sm:order-last max-sm:col-span-2 max-sm:col-start-2">
                    <span
                      className={cn("block h-3 rounded-r", r.key === NONE ? "bg-muted-foreground/40" : BAR)}
                      style={{ width: `${(r.n / max) * 100}%`, minWidth: 2 }}
                    />
                  </span>
                  <span className="flex items-baseline justify-end gap-2 tabular-nums">
                    <span className="min-w-14 text-right font-semibold">{nf.format(r.n)} เคส</span>
                    {r.note !== undefined ? (
                      <span className="w-16 text-right text-xs text-muted-foreground">{r.note}</span>
                    ) : null}
                  </span>
                </>
              );
              return (
                <li key={r.key}>
                  {r.href ? (
                    <Link href={r.href} prefetch={false} className={cn(ROW, PRESSABLE)}>
                      {body}
                    </Link>
                  ) : (
                    <button
                      type="button"
                      aria-pressed={selected === r.key}
                      onClick={() => onPick?.(r.key)}
                      className={cn(
                        ROW,
                        PRESSABLE,
                        selected === r.key && "bg-muted font-medium",
                        selected && selected !== r.key && "opacity-50 hover:opacity-100"
                      )}
                    >
                      {body}
                    </button>
                  )}
                </li>
              );
            })}
          </ol>
        ) : (
          <p className="py-8 text-center text-sm text-muted-foreground">ไม่มีข้อมูลในตัวกรองนี้</p>
        )}
        {rows.length > TOP ? (
          <Button variant="ghost" size="sm" className="mt-2" onClick={() => setMore(!more)}>
            {more ? `ดูแค่ ${TOP} อันดับแรก` : `ดู ${reach} อันดับแรก`}
          </Button>
        ) : null}
      </CardContent>
    </Card>
  );
}
