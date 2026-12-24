"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  Building2,
  CalendarDays,
  Construction,
  Lock,
  MapPin,
  Navigation,
  Pencil,
  Plus,
  Search,
  Trash2,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { dutyRange, mapLink } from "@/lib/site-duty";
import { techColor, textOn } from "@/lib/technician-colors";
import { PageHeader } from "@/components/app/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Chip, ChipRow } from "@/components/ui/chip";
import { Combobox } from "@/components/ui/combobox";
import { DatePicker } from "@/components/ui/date-picker";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Modal, ModalFooter } from "@/components/ui/modal";
import { Textarea } from "@/components/ui/textarea";
import { saveCompany } from "../companies/actions";
import { saveSite } from "../sites/actions";
import { deleteSiteDuty, saveSiteDuty } from "./actions";

export type Duty = {
  id: string;
  project_code: string;
  site_id: string | null;
  map_url: string;
  /** YYYY-MM-DD, both days included. */
  start_date: string;
  end_date: string;
  notes: string | null;
  /** Who assigned it. */
  by: string | null;
  technicianIds: string[];
};
export type SiteOption = { id: string; name: string; company_id: string | null; map_url: string | null };
type Tech = { id: string; name: string; nickname: string | null; color: string | null; active: boolean };
/** Something a technician is already down for. Only a job (`blocks`) stops a duty. */
export type Busy = { technicianId: string; start: string; end: string; blocks: boolean; label: string };

type When = "now" | "next" | "past";
const WHEN: Record<When, { label: string; badge: string; tone: "danger" | "info" | "muted" }> = {
  now: { label: "กำลังปฏิบัติงาน", badge: "ล็อกคิวอยู่", tone: "danger" },
  next: { label: "กำลังจะถึง", badge: "จองคิวแล้ว", tone: "info" },
  past: { label: "จบแล้ว", badge: "จบแล้ว", tone: "muted" },
};

const EMPTY = {
  project_code: "",
  company_id: "",
  site_id: "",
  map_url: "",
  start_date: "",
  end_date: "",
  notes: "",
  technician_ids: [] as string[],
  // Typed only when the customer or the site is not in the system yet.
  new_company: null as string | null,
  new_site: null as string | null,
  new_address: "",
};

const shortName = (t: Tech) => t.nickname || t.name;
const toPicker = (day: string) => (day ? `${day}T00:00` : "");
const overlaps = (a: { start: string; end: string }, start: string, end: string) =>
  a.start <= end && a.end >= start;
const daysIn = (start: string, end: string) =>
  Math.round((Date.parse(end) - Date.parse(start)) / 86_400_000) + 1;

export function SiteDutyView({
  today,
  duties,
  companies,
  sites,
  technicians,
  busy,
}: {
  today: string;
  duties: Duty[];
  companies: { id: string; name: string }[];
  sites: SiteOption[];
  technicians: Tech[];
  busy: Busy[];
}) {
  const router = useRouter();
  const [when, setWhen] = useState<"all" | When>("all");
  const [query, setQuery] = useState("");
  const [form, setForm] = useState<typeof EMPTY | null>(null);
  const [editing, setEditing] = useState<Duty | null>(null);
  const [techQuery, setTechQuery] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const companyById = useMemo(() => new Map(companies.map((c) => [c.id, c.name])), [companies]);
  const siteById = useMemo(() => new Map(sites.map((s) => [s.id, s])), [sites]);
  const techById = useMemo(() => new Map(technicians.map((t) => [t.id, t])), [technicians]);

  const whenOf = (d: Duty): When =>
    d.end_date < today ? "past" : d.start_date > today ? "next" : "now";
  const companyOf = (d: Duty) => {
    const id = d.site_id ? siteById.get(d.site_id)?.company_id : null;
    return id ? companyById.get(id) ?? null : null;
  };

  const counts = { now: 0, next: 0, past: 0 };
  for (const d of duties) counts[whenOf(d)]++;
  const q = query.trim().toLowerCase();
  // What is on now and coming first, soonest first; what is over after it.
  const shown = duties
    .filter((d) => when === "all" || whenOf(d) === when)
    .filter(
      (d) =>
        !q ||
        [
          d.project_code,
          d.site_id ? siteById.get(d.site_id)?.name : null,
          companyOf(d),
          ...d.technicianIds.flatMap((id) => [techById.get(id)?.name, techById.get(id)?.nickname]),
        ].some((v) => v?.toLowerCase().includes(q))
    )
    .sort((a, b) => {
      const [pa, pb] = [whenOf(a) === "past", whenOf(b) === "past"];
      if (pa !== pb) return pa ? 1 : -1;
      return pa ? b.end_date.localeCompare(a.end_date) : a.start_date.localeCompare(b.start_date);
    });

  function openCreate() {
    setEditing(null);
    setForm(EMPTY);
    setTechQuery("");
    setError(null);
  }
  function openEdit(d: Duty) {
    setEditing(d);
    setForm({
      ...EMPTY,
      project_code: d.project_code,
      company_id: (d.site_id && siteById.get(d.site_id)?.company_id) || "",
      site_id: d.site_id ?? "",
      map_url: d.map_url,
      start_date: d.start_date,
      end_date: d.end_date,
      notes: d.notes ?? "",
      technician_ids: d.technicianIds,
    });
    setTechQuery("");
    setError(null);
  }
  const set = (patch: Partial<typeof EMPTY>) => setForm((f) => (f ? { ...f, ...patch } : f));

  function remove(d: Duty) {
    const started = whenOf(d) !== "next";
    if (
      !confirm(
        `ลบ Site-Duty ${d.project_code} และปลดล็อกคิวช่าง ${d.technicianIds.length} คน?` +
          (started ? "\nถ้าช่างกลับก่อนกำหนด ให้แก้วันที่สิ้นสุดแทน เพื่อเก็บประวัติไว้" : "")
      )
    )
      return;
    startTransition(async () => {
      const res = await deleteSiteDuty(d.id);
      if (!res.ok) alert(res.error);
      router.refresh();
    });
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!form) return;
    setError(null);
    // Everything that can be told here is, before a customer or a site is
    // created for a duty that then cannot be saved.
    const link = mapLink(form.map_url);
    if (form.new_company !== null && !form.new_company.trim()) return setError("กรุณากรอกชื่อลูกค้าใหม่");
    if (form.new_site !== null) {
      if (!form.new_site.trim()) return setError("กรุณากรอกชื่อไซต์งานใหม่");
      if (form.new_company === null && !form.company_id) return setError("กรุณาเลือกลูกค้าของไซต์งานใหม่");
    } else if (!form.site_id && (!editing || editing.site_id)) return setError("กรุณาเลือกไซต์งาน");
    if (!link) return setError("กรุณาวางลิงก์ Google Maps ของไซต์งาน");
    if (!form.start_date || !form.end_date) return setError("กรุณาเลือกวันที่เริ่มและวันที่สิ้นสุด");
    if (form.end_date < form.start_date) return setError("วันที่สิ้นสุดอยู่ก่อนวันที่เริ่ม");
    if (!form.technician_ids.length) return setError("กรุณาเลือกช่างอย่างน้อย 1 คน");
    const stuck = form.technician_ids.filter((id) => clashesOf(id).some((c) => c.blocks));
    if (stuck.length) {
      return setError(
        `ช่างไม่ว่างในช่วงวันนี้: ${stuck.map((id) => shortName(techById.get(id)!)).join(", ")} — เอาออก หรือให้ผู้จ่ายงานย้ายงานก่อน`
      );
    }

    startTransition(async () => {
      let companyId = form.company_id;
      let siteId = form.site_id;
      if (form.new_company !== null) {
        const res = await saveCompany({ name: form.new_company });
        if (!res.ok) return setError(res.error);
        companyId = res.id!;
        // Kept in the form, so trying again after a later step fails does not
        // create the customer twice.
        set({ company_id: companyId, new_company: null });
      }
      if (form.new_site !== null) {
        const res = await saveSite({
          name: form.new_site,
          company_id: companyId,
          address: form.new_address,
          map_url: link,
        });
        if (!res.ok) {
          router.refresh();
          return setError(res.error);
        }
        siteId = res.id!;
        set({ site_id: siteId, new_site: null });
      }
      const res = await saveSiteDuty({
        id: editing?.id,
        project_code: form.project_code,
        site_id: siteId || null,
        map_url: link,
        start_date: form.start_date,
        end_date: form.end_date,
        notes: form.notes,
        technician_ids: form.technician_ids,
      });
      // Either way: a refusal means what is on screen is out of date.
      router.refresh();
      if (!res.ok) return setError(res.error);
      setForm(null);
    });
  }

  /** What a technician is down for on the form's days, this duty aside. */
  function clashesOf(id: string): { label: string; blocks: boolean }[] {
    if (!form?.start_date || !form.end_date || form.end_date < form.start_date) return [];
    const { start_date: start, end_date: end } = form;
    const had = editing?.technicianIds.includes(id) ? editing : null;
    return [
      ...duties
        .filter(
          (d) =>
            d.id !== editing?.id &&
            d.technicianIds.includes(id) &&
            d.start_date <= end &&
            d.end_date >= start
        )
        .map((d) => ({
          label: `Site-Duty ${d.project_code} (${dutyRange(d.start_date, d.end_date)})`,
          blocks: true,
        })),
      ...busy
        .filter((b) => b.technicianId === id && overlaps(b, start, end))
        // A job the duty has lived with so far does not stop it being changed.
        .filter((b) => !(b.blocks && had && overlaps(b, had.start_date, had.end_date)))
        .map((b) => ({ label: `${b.label} (${dutyRange(b.start, b.end)})`, blocks: b.blocks })),
    ];
  }

  const formCompany = form?.company_id ?? "";
  const formSite = form?.site_id ?? "";
  const siteOptions = useMemo(
    () =>
      sites
        .filter((s) => !formCompany || s.company_id === formCompany || s.id === formSite)
        .map((s) => ({
          value: s.id,
          label: s.name,
          hint: formCompany ? undefined : (s.company_id && companyById.get(s.company_id)) || undefined,
        })),
    [sites, companyById, formCompany, formSite]
  );
  const companyOptions = useMemo(() => companies.map((c) => ({ value: c.id, label: c.name })), [companies]);

  function selectSite(id: string) {
    const s = siteById.get(id);
    set({
      site_id: id,
      ...(s?.company_id ? { company_id: s.company_id } : {}),
      // The map follows the site; a site with none leaves what was typed.
      ...(s?.map_url ? { map_url: s.map_url } : {}),
    });
  }

  const datesReady = !!form?.start_date && !!form.end_date && form.end_date >= form.start_date;
  const tq = techQuery.trim().toLowerCase();
  const pickable = technicians.filter(
    (t) =>
      (t.active || form?.technician_ids.includes(t.id)) &&
      (!tq || t.name.toLowerCase().includes(tq) || t.nickname?.toLowerCase().includes(tq))
  );
  const link = form ? mapLink(form.map_url) : null;

  return (
    <div>
      <PageHeader
        title="มอบหมาย Site-Duty"
        subtitle="ขอตัวช่างไปทำงานที่ไซต์โครงการ — คิวงานของช่างจะถูกล็อกตลอดช่วงวันที่กำหนด"
      >
        <Button onClick={openCreate}>
          <Plus className="h-4 w-4" /> มอบหมาย Site-Duty
        </Button>
      </PageHeader>

      {duties.length === 0 ? (
        <EmptyState
          icon={Construction}
          title="ยังไม่มี Site-Duty"
          description="เลือกโครงการ ไซต์งาน ช่วงวันที่ และช่าง ระบบจะล็อกคิวงานของช่างให้"
          action={
            <Button onClick={openCreate}>
              <Plus className="h-4 w-4" /> มอบหมาย Site-Duty
            </Button>
          }
        />
      ) : (
        <>
          <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-center">
            <div className="relative w-full sm:max-w-xs">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="ค้นหาโครงการ ไซต์ ลูกค้า หรือช่าง…"
                aria-label="ค้นหา Site-Duty"
                enterKeyHint="search"
                className="pl-9"
              />
            </div>
            <ChipRow aria-label="ช่วงเวลา">
              <Chip active={when === "all"} count={duties.length} onClick={() => setWhen("all")}>
                ทั้งหมด
              </Chip>
              {(["now", "next", "past"] as const).map((w) => (
                <Chip key={w} active={when === w} count={counts[w]} onClick={() => setWhen(w)}>
                  {WHEN[w].label}
                </Chip>
              ))}
            </ChipRow>
          </div>

          {shown.length === 0 ? (
            <p className="rounded-lg border border-dashed border-border py-10 text-center text-sm text-muted-foreground">
              ไม่พบรายการตามที่ค้นหา
            </p>
          ) : (
            <ul className="grid grid-cols-1 gap-3 xl:grid-cols-2">
              {shown.map((d) => {
                const w = whenOf(d);
                const company = companyOf(d);
                return (
                  <li
                    key={d.id}
                    className={cn(
                      "flex flex-col gap-3 rounded-lg border border-border bg-card p-4 shadow-sm",
                      w === "past" && "opacity-75"
                    )}
                  >
                    <div className="flex items-start gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          <span className="break-words font-semibold">{d.project_code}</span>
                          <Badge tone={WHEN[w].tone}>
                            {w === "past" ? null : <Lock className="h-3 w-3" />} {WHEN[w].badge}
                          </Badge>
                        </div>
                        <div className="mt-1 space-y-0.5 text-sm text-muted-foreground">
                          <div className="flex items-start gap-1.5">
                            <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                            <span className="min-w-0 break-words text-foreground">
                              {(d.site_id && siteById.get(d.site_id)?.name) || "ไซต์ถูกลบแล้ว"}
                            </span>
                          </div>
                          {company ? (
                            <div className="flex items-start gap-1.5">
                              <Building2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                              <span className="min-w-0 break-words">{company}</span>
                            </div>
                          ) : null}
                          <div className="flex items-start gap-1.5">
                            <CalendarDays className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                            <span>
                              {dutyRange(d.start_date, d.end_date)} · {daysIn(d.start_date, d.end_date)} วัน
                            </span>
                          </div>
                        </div>
                      </div>
                      <div className="flex shrink-0 gap-1">
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label={`แก้ไข Site-Duty ${d.project_code}`}
                          title="แก้ไข"
                          onClick={() => openEdit(d)}
                        >
                          <Pencil className="h-4 w-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          disabled={pending}
                          aria-label={`ลบ Site-Duty ${d.project_code}`}
                          title="ลบและปลดล็อกคิว"
                          onClick={() => remove(d)}
                        >
                          <Trash2 className="h-4 w-4 text-destructive" />
                        </Button>
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {d.technicianIds.map((id) => {
                        const t = techById.get(id);
                        if (!t) return null;
                        return (
                          <span
                            key={id}
                            title={t.name}
                            className="max-w-full truncate rounded-full px-2.5 py-0.5 text-xs font-medium"
                            style={{ backgroundColor: techColor(t), color: textOn(techColor(t)) }}
                          >
                            {shortName(t)}
                          </span>
                        );
                      })}
                    </div>
                    {d.notes ? <p className="whitespace-pre-line break-words text-sm">{d.notes}</p> : null}
                    <div className="mt-auto flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                      <span>{d.by ? `มอบหมายโดย ${d.by}` : ""}</span>
                      <a
                        href={d.map_url}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex min-h-(--control-h) items-center gap-1.5 rounded-md px-2 text-sm font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <Navigation className="h-4 w-4" /> Google Maps
                      </a>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}

      {form ? (
        <Modal
          open
          onClose={() => setForm(null)}
          title={editing ? "แก้ไข Site-Duty" : "มอบหมาย Site-Duty"}
          size="lg"
        >
          <form onSubmit={submit} className="space-y-4">
            <div>
              <Label htmlFor="project_code">รหัสโครงการ *</Label>
              <Input
                id="project_code"
                value={form.project_code}
                onChange={(e) => set({ project_code: e.target.value })}
                required
                autoFocus
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="min-w-0">
                <Label htmlFor="company_id">ลูกค้า</Label>
                {form.new_company !== null ? (
                  <Input
                    id="company_id"
                    value={form.new_company}
                    onChange={(e) => set({ new_company: e.target.value })}
                    placeholder="ชื่อลูกค้าใหม่ (บริษัท)"
                  />
                ) : (
                  <Combobox
                    id="company_id"
                    value={form.company_id}
                    onChange={(company_id) =>
                      set({
                        company_id,
                        // A site of another customer does not follow along.
                        ...(company_id && siteById.get(form.site_id)?.company_id !== company_id
                          ? { site_id: "" }
                          : {}),
                      })
                    }
                    placeholder="— เลือกลูกค้า —"
                    options={companyOptions}
                  />
                )}
                <NewToggle
                  on={form.new_company !== null}
                  label="เพิ่มลูกค้าใหม่"
                  onClick={() =>
                    form.new_company !== null
                      ? set({ new_company: null })
                      : // A new customer has no site yet, so its site is new too.
                        set({ new_company: "", company_id: "", site_id: "", new_site: form.new_site ?? "" })
                  }
                />
              </div>
              <div className="min-w-0">
                <Label htmlFor="site_id">ไซต์งาน *</Label>
                {form.new_site !== null ? (
                  <div className="space-y-2">
                    <Input
                      id="site_id"
                      value={form.new_site}
                      onChange={(e) => set({ new_site: e.target.value })}
                      placeholder="ชื่อไซต์งานใหม่"
                    />
                    <Input
                      aria-label="ที่อยู่ไซต์งานใหม่"
                      value={form.new_address}
                      onChange={(e) => set({ new_address: e.target.value })}
                      placeholder="ที่อยู่ (ไม่บังคับ)"
                    />
                  </div>
                ) : (
                  <Combobox
                    id="site_id"
                    value={form.site_id}
                    onChange={selectSite}
                    placeholder="— เลือกไซต์งาน —"
                    options={siteOptions}
                  />
                )}
                {form.new_company !== null ? null : (
                  <NewToggle
                    on={form.new_site !== null}
                    label="เพิ่มไซต์งานใหม่"
                    onClick={() =>
                      set(form.new_site !== null ? { new_site: null } : { new_site: "", site_id: "" })
                    }
                  />
                )}
              </div>
            </div>

            <div>
              <Label htmlFor="map_url">Google Maps *</Label>
              {/* Not type="url": it refuses a link pasted with the place's name. */}
              <Input
                id="map_url"
                inputMode="url"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                value={form.map_url}
                onChange={(e) => set({ map_url: e.target.value })}
                placeholder="วางลิงก์จาก Google Maps เช่น https://maps.app.goo.gl/…"
                required
              />
              {link ? (
                <a
                  href={link}
                  target="_blank"
                  rel="noreferrer"
                  className="mt-1 inline-flex items-center gap-1 py-1 text-xs font-medium text-primary hover:underline"
                >
                  <Navigation className="h-3.5 w-3.5" /> เปิดดูแผนที่
                </a>
              ) : null}
            </div>

            <div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <Label htmlFor="start_date">วันที่เริ่ม *</Label>
                  <DatePicker
                    id="start_date"
                    withTime={false}
                    value={toPicker(form.start_date)}
                    onChange={(v) => {
                      const start_date = v.slice(0, 10);
                      set({
                        start_date,
                        ...(!form.end_date || form.end_date < start_date ? { end_date: start_date } : {}),
                      });
                    }}
                  />
                </div>
                <div>
                  <Label htmlFor="end_date">วันที่สิ้นสุด *</Label>
                  <DatePicker
                    id="end_date"
                    withTime={false}
                    align="right"
                    value={toPicker(form.end_date)}
                    onChange={(v) => set({ end_date: v.slice(0, 10) })}
                  />
                </div>
              </div>
              {datesReady ? (
                <p className="mt-1 text-xs text-muted-foreground">
                  รวม {daysIn(form.start_date, form.end_date)} วัน
                </p>
              ) : null}
            </div>

            <div>
              <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                <Label htmlFor="tech_search">ช่าง *</Label>
                <span className="text-xs text-muted-foreground">
                  เลือกแล้ว {form.technician_ids.length} คน
                </span>
              </div>
              {datesReady ? (
                <>
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      id="tech_search"
                      value={techQuery}
                      onChange={(e) => setTechQuery(e.target.value)}
                      // Enter in here is a search, not the form.
                      onKeyDown={(e) => {
                        if (e.key === "Enter") e.preventDefault();
                      }}
                      placeholder="ค้นหาชื่อหรือชื่อเล่น…"
                      className="pl-9"
                    />
                  </div>
                  <ul className="mt-2 max-h-[min(45dvh,20rem)] divide-y divide-border overflow-y-auto overscroll-contain rounded-md border border-border">
                    {pickable.length === 0 ? (
                      <li className="px-3 py-6 text-center text-sm text-muted-foreground">ไม่พบช่างที่ค้นหา</li>
                    ) : (
                      pickable.map((t) => {
                        const on = form.technician_ids.includes(t.id);
                        const clashes = clashesOf(t.id);
                        const blocked = clashes.some((c) => c.blocks);
                        return (
                          <li key={t.id}>
                            <label
                              className={cn(
                                "flex min-h-(--control-h) items-start gap-3 px-3 py-2",
                                blocked && !on
                                  ? "cursor-not-allowed"
                                  : "cursor-pointer hover:bg-muted/40 active:bg-muted/70"
                              )}
                            >
                              <input
                                type="checkbox"
                                checked={on}
                                // One already ticked can always be unticked.
                                disabled={blocked && !on}
                                onChange={() =>
                                  set({
                                    technician_ids: on
                                      ? form.technician_ids.filter((x) => x !== t.id)
                                      : [...form.technician_ids, t.id],
                                  })
                                }
                                className="mt-0.5 h-4 w-4 shrink-0 accent-primary pointer-coarse:h-5 pointer-coarse:w-5"
                              />
                              <span className="min-w-0 flex-1 text-sm">
                                <span className={cn("font-medium", blocked && !on && "text-muted-foreground")}>
                                  {shortName(t)}
                                </span>
                                {t.nickname ? (
                                  <span className="ml-1.5 text-xs text-muted-foreground">{t.name}</span>
                                ) : null}
                                {clashes.slice(0, 3).map((c, i) => (
                                  <span key={i} className="block break-words text-xs text-muted-foreground">
                                    {c.label}
                                  </span>
                                ))}
                                {clashes.length > 3 ? (
                                  <span className="block text-xs text-muted-foreground">
                                    และอีก {clashes.length - 3} รายการ
                                  </span>
                                ) : null}
                              </span>
                              <Badge
                                tone={blocked ? "danger" : clashes.length ? "warning" : "success"}
                                className="shrink-0"
                              >
                                {blocked ? "ไม่ว่าง" : clashes.length ? "ลา/กิจกรรม" : "ว่าง"}
                              </Badge>
                            </label>
                          </li>
                        );
                      })
                    )}
                  </ul>
                  <p className="mt-1 text-xs text-muted-foreground">
                    ช่างที่มีใบงานหรือ Site-Duty อื่นในช่วงนี้เลือกไม่ได้ — ให้ผู้จ่ายงานย้ายงานก่อน
                  </p>
                </>
              ) : (
                <p className="rounded-md border border-dashed border-border px-3 py-4 text-center text-sm text-muted-foreground">
                  เลือกช่วงวันที่ก่อน เพื่อดูว่าช่างคนไหนว่าง
                </p>
              )}
            </div>

            <div>
              <Label htmlFor="notes">หมายเหตุ</Label>
              <Textarea id="notes" value={form.notes} onChange={(e) => set({ notes: e.target.value })} />
            </div>

            <ModalFooter>
              {error ? (
                <p role="alert" className="whitespace-pre-line break-words text-destructive">
                  {error}
                </p>
              ) : null}
              <Button type="button" variant="secondary" onClick={() => setForm(null)}>
                ยกเลิก
              </Button>
              <Button type="submit" disabled={pending}>
                <Lock className="h-4 w-4" />
                {pending ? "กำลังบันทึก…" : editing ? "บันทึกการแก้ไข" : "มอบหมายและล็อกคิว"}
              </Button>
            </ModalFooter>
          </form>
        </Modal>
      ) : null}
    </div>
  );
}

/** Under a picker: type a new one instead, or go back to the list. */
function NewToggle({ on, label, onClick }: { on: boolean; label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="mt-1 inline-flex items-center gap-1 rounded py-1 text-xs font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:min-h-11 pointer-coarse:text-sm"
    >
      {on ? (
        "เลือกจากรายการเดิม"
      ) : (
        <>
          <Plus className="h-3.5 w-3.5" /> {label}
        </>
      )}
    </button>
  );
}
