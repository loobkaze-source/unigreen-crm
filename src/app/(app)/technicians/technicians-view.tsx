"use client";

import { useMemo, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Crown,
  FileBarChart,
  HardHat,
  Mail,
  MapPin,
  Pencil,
  Phone,
  Plus,
  Search,
  Shuffle,
  ShieldCheck,
  Trash2,
  UsersRound,
  X,
} from "lucide-react";
import type { Technician, TechnicianTeam, TechnicianTeamMember } from "@/lib/database.types";
import { PageHeader } from "@/components/app/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Modal, ModalFooter } from "@/components/ui/modal";
import { Chip } from "@/components/ui/chip";
import { Combobox } from "@/components/ui/combobox";
import { EmptyState } from "@/components/ui/empty-state";
import {
  useDataTable,
  DataTableCardFilters,
  DataTableCardsFooter,
  DataTableFrame,
  DataTableHead,
  DataTableNoMatch,
  DataTableFilterToggle,
  DataTableSortSelect,
  ListCard,
  listCardsClass,
  listTableClass,
  type ColumnDef,
} from "@/components/ui/data-table";
import { cn, initials } from "@/lib/utils";
import { TECH_COLORS, randomTechColor, techColor, textOn } from "@/lib/technician-colors";
import { REGIONS, provincesOf } from "@/lib/thai-region";
import {
  saveTechnician,
  deleteTechnician,
  saveTeam,
  deleteTeam,
  setTeamMember,
  setTeamLeader,
  setTechnicianZone,
} from "./actions";
import { forgetFormOptions } from "../work-orders/form-options-cache";

/**
 * The skills the import form asks about, in its order, then the three this app
 * had that the form does not. "Dispensor" was a misspelling — the form and the
 * work-order types both say Dispenser, so this does too.
 *
 * A skill that is not on this list is still stored and still saved, but has no
 * chip to turn off, so the list has to keep up with the form.
 */
const SKILLS = [
  "Solar", "EV", "ATG", "POS", "Pump", "Dispenser",
  "Tire Inflator", "Loading Arm", "Tank Truck", "Repair Nozzle ZVA",
  "3D Calibex", "EZY 3 Locator Plus", "Test VRI", "VIMS SGB", "V L Ratio",
  "ibank", "Civil", "Elec", "Tank Test",
];

/** Safety certifications ("ใบเซอร์"). The list is a starting set — any custom
 *  certificate can be added in the form. */
const CERTS = [
  "จป.หัวหน้างาน",
  "จป.บริหาร",
  "จป.ที่สูง",
  "จป.ไฟฟ้า",
  "จป.ที่อับอากาศ",
  "จป.4ผู้",
];
/** A ticked certificate in the form: amber where a ticked skill is blue, as in
 *  the list. A deep amber, because the label on it is white. */
const CERT_ON = "border-amber-700 bg-amber-700 text-white";

const EMPTY = {
  name: "",
  nickname: "",
  email: "",
  phone: "",
  skills: [] as string[],
  certifications: [] as string[],
  active: "true",
  team_ids: [] as string[],
  color: "",
  zones: [] as string[],
};

const NO_TEAM = "ยังไม่มีทีม";
const NO_ZONE = "ไม่ได้ประจำเขต";
/** The zones with their provinces, which never change while the page is open. */
const ZONE_CARDS = REGIONS.map((z) => ({ ...z, provinces: provincesOf(z.value) }));
const zoneLabel = (code: string) => REGIONS.find((z) => z.value === code)?.label ?? code;
/** "สมชาย (ต้อง)" — the nickname is what the crew actually calls each other. */
const techLabel = (t: Pick<Technician, "name" | "nickname">) =>
  t.nickname ? `${t.name} (${t.nickname})` : t.name;

/**
 * The technician's badge: their whole nickname (or initials, without one) on
 * their own colour. A circle for a short name, stretching into a pill for a
 * long one, so "หนุ่ม" is never cut to "หนุ่".
 */
function TechBadge({
  t,
  color,
  small = false,
}: {
  t: Pick<Technician, "id" | "name" | "nickname" | "color">;
  /** Overrides the stored colour, for the edit form's preview. */
  color?: string;
  small?: boolean;
}) {
  const bg = color || techColor(t);
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center justify-center whitespace-nowrap rounded-full font-semibold",
        small ? "h-7 min-w-7 px-1.5 text-[11px]" : "h-9 min-w-9 px-2.5 text-xs"
      )}
      style={{ backgroundColor: bg, color: textOn(bg) }}
      title={techLabel(t)}
    >
      {t.nickname?.trim() || initials(t.name)}
    </span>
  );
}

export function TechniciansView({
  technicians,
  teams,
  teamMembers,
  projectEngineers,
  isAdmin = false,
}: {
  technicians: Technician[];
  teams: TechnicianTeam[];
  /** Who is in which team; one technician can be in several. */
  teamMembers: TechnicianTeamMember[];
  /** Those on the roster as Project Engineer: for project sites, in no team. */
  projectEngineers: string[];
  /** Admins also get the work report (allowances, evaluation). */
  isAdmin?: boolean;
}) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Technician | null>(null);
  const [form, setForm] = useState(EMPTY);
  const [customCert, setCustomCert] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  /** The add/rename-team dialog; null = closed, no id = a new team. */
  const [teamForm, setTeamForm] = useState<{ id?: string; name: string } | null>(null);
  const [teamError, setTeamError] = useState<string | null>(null);
  const formRef = useRef<HTMLFormElement>(null);

  // The colour, the skills and the certificates are picked with buttons, and a
  // button that only sets state fires no DOM event. The dialog counts edits by
  // the change events that reach it, so one is sent by hand; otherwise a stray
  // tap outside would close a half-edited technician without asking.
  function markEdited() {
    formRef.current?.dispatchEvent(new Event("change", { bubbles: true }));
  }

  /** The teams a technician is in, in the order the teams are listed. */
  const teamsOf = useMemo(() => {
    const m = new Map<string, TechnicianTeam[]>();
    for (const team of teams)
      for (const x of teamMembers)
        if (x.team_id === team.id) m.set(x.technician_id, [...(m.get(x.technician_id) ?? []), team]);
    return (id: string) => m.get(id) ?? [];
  }, [teams, teamMembers]);
  const membersOf = useMemo(() => {
    const m = new Map<string, Technician[]>();
    for (const t of technicians)
      for (const team of teamsOf(t.id)) m.set(team.id, [...(m.get(team.id) ?? []), t]);
    // The leader first, then the members by name.
    for (const team of teams)
      m.get(team.id)?.sort(
        (a, b) =>
          Number(b.id === team.leader_id) - Number(a.id === team.leader_id) ||
          a.name.localeCompare(b.name, "th")
      );
    return m;
  }, [technicians, teams, teamsOf]);
  const teamless = useMemo(
    () => technicians.filter((t) => !teamsOf(t.id).length && !projectEngineers.includes(t.id)),
    [technicians, teamsOf, projectEngineers]
  );

  function submitTeam(e: React.FormEvent) {
    e.preventDefault();
    if (!teamForm) return;
    setTeamError(null);
    startTransition(async () => {
      const res = await saveTeam(teamForm);
      if (!res.ok) return setTeamError(res.error);
      setTeamForm(null);
      forgetFormOptions();
      router.refresh();
    });
  }
  function removeTeam(team: TechnicianTeam) {
    const n = membersOf.get(team.id)?.length ?? 0;
    const msg = n
      ? `ลบ "${team.name}"? ช่าง ${n} คนในทีมจะยังอยู่ในทะเบียน แต่จะไม่ได้อยู่ในทีมนี้แล้ว`
      : `ลบ "${team.name}"?`;
    if (!confirm(msg)) return;
    startTransition(async () => {
      const res = await deleteTeam(team.id);
      if (!res.ok) return alert(res.error);
      forgetFormOptions();
      router.refresh();
    });
  }
  function makeLeader(teamId: string, techId: string | null) {
    startTransition(async () => {
      const res = await setTeamLeader(teamId, techId);
      if (!res.ok) return alert(res.error);
      forgetFormOptions();
      router.refresh();
    });
  }
  function setMember(teamId: string, techId: string, member: boolean) {
    startTransition(async () => {
      const res = await setTeamMember(teamId, techId, member);
      if (!res.ok) return alert(res.error);
      forgetFormOptions();
      router.refresh();
    });
  }

  function setZone(zone: string, techId: string, member: boolean) {
    startTransition(async () => {
      const res = await setTechnicianZone(techId, zone, member);
      if (!res.ok) return alert(res.error);
      router.refresh();
    });
  }

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return technicians;
    return technicians.filter(
      (t) =>
        t.name.toLowerCase().includes(q) ||
        (t.nickname || "").toLowerCase().includes(q) ||
        (t.skills || []).some((s) => s.toLowerCase().includes(q)) ||
        (t.certifications || []).some((c) => c.toLowerCase().includes(q))
    );
  }, [technicians, query]);

  const columns = useMemo<ColumnDef<Technician>[]>(
    () => [
      {
        key: "name",
        header: "ชื่อ",
        sortAccessor: (t) => t.name,
        filter: { kind: "text", accessor: (t) => t.name },
      },
      {
        key: "team",
        header: "ทีม",
        // Wide enough for its filter box to read "ทั้งหมด" and for a team badge.
        className: "w-36",
        sortAccessor: (t) => teamsOf(t.id).map((x) => x.name).join(", ") || null,
        filter: {
          kind: "select",
          accessor: (t) => {
            const names = teamsOf(t.id).map((x) => x.name);
            return names.length ? names : NO_TEAM;
          },
        },
      },
      {
        key: "zones",
        header: "เขต",
        className: "w-32",
        sortAccessor: (t) => t.zones?.join(", ") || null,
        filter: {
          kind: "select",
          accessor: (t) => (t.zones?.length ? t.zones : NO_ZONE),
          options: [
            ...REGIONS.map((z) => ({ value: z.value as string, label: z.label })),
            { value: NO_ZONE, label: NO_ZONE },
          ],
        },
      },
      {
        key: "skills",
        header: "ความชำนาญ",
        filter: {
          kind: "select",
          accessor: (t) => t.skills ?? [],
          options: SKILLS.map((s) => ({ value: s, label: s })),
        },
      },
      {
        key: "certifications",
        header: "ใบเซอร์",
        className: "w-64",
        filter: {
          kind: "select",
          accessor: (t) => t.certifications ?? [],
          options: CERTS.map((c) => ({ value: c, label: c })),
        },
      },
      {
        key: "contact",
        header: "ติดต่อ",
        sortAccessor: (t) => t.phone,
        filter: { kind: "text", accessor: (t) => `${t.phone || ""} ${t.email || ""}` },
      },
      {
        key: "active",
        header: "สถานะ",
        className: "w-32",
        sortAccessor: (t) => (t.active ? "1" : "0"),
        filter: {
          kind: "select",
          accessor: (t) => (t.active ? "1" : "0"),
          options: [
            { value: "1", label: "ใช้งาน" },
            { value: "0", label: "พักงาน" },
          ],
        },
      },
      { key: "_actions", header: "" },
    ],
    [teamsOf]
  );
  const table = useDataTable(filtered, columns, {
    initialSort: { key: "name", dir: "asc" },
  });

  // No openCreate: a technician record only comes from a user holding the
  // Technician role, and the page adds those itself each time it opens
  // (syncTechnicianUsers in page.tsx).
  function openEdit(t: Technician) {
    setEditing(t);
    setForm({
      name: t.name,
      nickname: t.nickname || "",
      email: t.email || "",
      phone: t.phone || "",
      skills: t.skills || [],
      certifications: t.certifications || [],
      active: t.active ? "true" : "false",
      team_ids: teamsOf(t.id).map((x) => x.id),
      color: techColor(t),
      zones: t.zones || [],
    });
    setCustomCert("");
    setError(null);
    setOpen(true);
  }
  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    startTransition(async () => {
      const res = await saveTechnician({
        id: editing?.id,
        name: form.name,
        nickname: form.nickname,
        email: form.email,
        phone: form.phone,
        skills: form.skills,
        certifications: form.certifications,
        active: form.active === "true",
        team_ids: form.team_ids,
        color: form.color || undefined,
        zones: form.zones,
      });
      if (!res.ok) return setError(res.error);
      forgetFormOptions();
      setOpen(false);
      router.refresh();
    });
  }
  function remove(t: Technician) {
    if (!confirm(`ลบช่าง "${t.name}"?`)) return;
    startTransition(async () => {
      const res = await deleteTechnician(t.id);
      if (!res.ok) alert(res.error);
      else router.refresh();
    });
  }
  function toggleSkill(s: string) {
    markEdited();
    setForm((f) => ({
      ...f,
      skills: f.skills.includes(s)
        ? f.skills.filter((x) => x !== s)
        : [...f.skills, s],
    }));
  }
  function toggleTeam(id: string) {
    markEdited();
    setForm((f) => ({
      ...f,
      team_ids: f.team_ids.includes(id) ? f.team_ids.filter((x) => x !== id) : [...f.team_ids, id],
    }));
  }
  function toggleZone(z: string) {
    markEdited();
    setForm((f) => ({
      ...f,
      zones: f.zones.includes(z) ? f.zones.filter((x) => x !== z) : [...f.zones, z],
    }));
  }
  function toggleCert(c: string) {
    markEdited();
    setForm((f) => ({
      ...f,
      certifications: f.certifications.includes(c)
        ? f.certifications.filter((x) => x !== c)
        : [...f.certifications, c],
    }));
  }
  function addCustomCert() {
    const c = customCert.trim();
    if (!c) return;
    setForm((f) => ({
      ...f,
      certifications: f.certifications.includes(c)
        ? f.certifications
        : [...f.certifications, c],
    }));
    setCustomCert("");
  }
  function removeCert(c: string) {
    markEdited();
    setForm((f) => ({ ...f, certifications: f.certifications.filter((x) => x !== c) }));
  }
  function pickColor(color: string) {
    markEdited();
    setForm((f) => ({ ...f, color }));
  }

  return (
    <div>
      <PageHeader title="กองช่าง" subtitle="ทีมช่างเทคนิคสำหรับงานบริการภาคสนาม — จัดช่างเข้าทีม">
        {isAdmin ? (
          // A link dressed as the secondary button beside it. The label is
          // shorter on a phone, where the header's actions share a narrow row.
          <Link
            href="/technicians/report"
            title="รายงานการทำงาน"
            className="inline-flex h-(--control-h) items-center gap-2 whitespace-nowrap rounded-md border border-border bg-card px-3 text-sm font-medium shadow-sm transition-colors hover:bg-muted active:bg-border/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background sm:px-4"
          >
            <FileBarChart className="h-4 w-4 text-primary" />
            <span className="sm:hidden">รายงาน</span>
            <span className="hidden sm:inline">รายงานการทำงาน</span>
          </Link>
        ) : null}
        <Button
          onClick={() => {
            setTeamError(null);
            setTeamForm({ name: "" });
          }}
        >
          <Plus className="h-4 w-4" /> เพิ่มทีม
        </Button>
      </PageHeader>

      {/* Zones: each part of the country and its ช่างเขต. */}
      <section className="mb-6" aria-labelledby="zones_heading">
        <h2 id="zones_heading" className="mb-3 text-sm font-semibold">
          โซนนิ่ง — ช่างเขต
        </h2>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4 xl:grid-cols-3">
          {ZONE_CARDS.map((zone) => {
            const inZone = technicians
              .filter((t) => t.zones?.includes(zone.value))
              .sort((a, b) => a.name.localeCompare(b.name, "th"));
            const candidates = technicians
              .filter(
                (t) =>
                  t.active && !t.zones?.includes(zone.value) && !projectEngineers.includes(t.id)
              )
              .sort((a, b) => a.name.localeCompare(b.name, "th"))
              .map((t) => ({
                value: t.id,
                label: techLabel(t),
                hint: t.zones?.length ? `เขต ${t.zones.join(", ")}` : NO_ZONE,
              }));
            return (
              <div
                key={zone.value}
                className="flex min-w-0 flex-col rounded-lg border border-border bg-card p-4 shadow-sm"
              >
                <div className="flex items-center gap-2">
                  <MapPin className="h-4 w-4 shrink-0 text-primary" />
                  <h3 className="min-w-0 text-sm font-semibold">{zone.label}</h3>
                  <span
                    className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-xs tabular-nums text-muted-foreground"
                    title={`ช่างเขต ${inZone.length} คน`}
                  >
                    {inZone.length}
                  </span>
                </div>
                <details className="mb-3 text-xs text-muted-foreground">
                  <summary className="cursor-pointer rounded-sm py-1 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:py-3">
                    {zone.provinces.length} จังหวัด
                  </summary>
                  <p className="break-words">{zone.provinces.join(" · ")}</p>
                </details>
                {inZone.length === 0 ? (
                  <p className="mb-3 text-xs text-muted-foreground">ยังไม่มีช่างเขต</p>
                ) : (
                  <ul className="mb-3 space-y-1.5 pointer-coarse:space-y-0.5">
                    {inZone.map((t) => (
                      <li key={t.id} className="flex items-center gap-2 text-sm">
                        <TechBadge t={t} small />
                        <span
                          className={cn(
                            "min-w-0 flex-1 truncate",
                            !t.active && "text-muted-foreground"
                          )}
                          title={techLabel(t)}
                        >
                          {t.name}
                          {!t.active ? " · พักงาน" : ""}
                        </span>
                        <button
                          type="button"
                          onClick={() => setZone(zone.value, t.id, false)}
                          disabled={pending}
                          title="เอาออกจากเขต"
                          aria-label={`เอา ${t.name} ออกจากเขต ${zone.value}`}
                          className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-muted hover:text-destructive active:bg-border/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 pointer-coarse:-mr-2 pointer-coarse:h-11 pointer-coarse:w-11"
                        >
                          <X className="h-3.5 w-3.5 pointer-coarse:h-4 pointer-coarse:w-4" />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                <div className="mt-auto">
                  <Combobox
                    value=""
                    onChange={(id) => {
                      if (id) setZone(zone.value, id, true);
                    }}
                    options={candidates}
                    placeholder="+ กำหนดช่างเขต…"
                    emptyText="ไม่มีช่างให้เพิ่ม"
                    allowClear={false}
                    disabled={pending}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Teams: each crew and who is in it. */}
      <section className="mb-6">
        {teams.length === 0 ? (
          <div className="rounded-lg border border-dashed border-border px-4 py-6 text-center text-sm text-muted-foreground">
            ยังไม่มีทีม — กด &ldquo;เพิ่มทีม&rdquo; เพื่อสร้างทีม เช่น ทีม A, ทีม B แล้วใส่ช่างเข้าทีม
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4 xl:grid-cols-3 2xl:grid-cols-4">
            {teams.map((team) => {
              const members = membersOf.get(team.id) ?? [];
              const candidates = technicians
                .filter((t) => !members.includes(t) && !projectEngineers.includes(t.id))
                .sort((a, b) => a.name.localeCompare(b.name, "th"))
                .map((t) => ({
                  value: t.id,
                  label: techLabel(t),
                  hint: teamsOf(t.id).length
                    ? `อยู่ ${teamsOf(t.id).map((x) => x.name).join(", ")}`
                    : NO_TEAM,
                }));
              return (
                <div
                  key={team.id}
                  className="flex min-w-0 flex-col rounded-lg border border-border bg-card p-4 shadow-sm"
                >
                  <div className="mb-3 flex items-center gap-2">
                    <UsersRound className="h-4 w-4 shrink-0 text-primary" />
                    <h3 className="min-w-0 truncate text-sm font-semibold">{team.name}</h3>
                    <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-xs tabular-nums text-muted-foreground">
                      {members.length}
                    </span>
                    {/* Small beside the team's name for a mouse; a full target
                        each under a thumb, pulled out so the card's own padding
                        absorbs the extra size. */}
                    <div className="-my-1.5 -mr-2 ml-auto flex shrink-0">
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7 pointer-coarse:h-11 pointer-coarse:w-11"
                        title="เปลี่ยนชื่อทีม"
                        aria-label={`เปลี่ยนชื่อ ${team.name}`}
                        onClick={() => {
                          setTeamError(null);
                          setTeamForm({ id: team.id, name: team.name });
                        }}
                      >
                        <Pencil className="h-3.5 w-3.5 pointer-coarse:h-4 pointer-coarse:w-4" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7 pointer-coarse:h-11 pointer-coarse:w-11"
                        title="ลบทีม"
                        aria-label={`ลบ ${team.name}`}
                        onClick={() => removeTeam(team)}
                        disabled={pending}
                      >
                        <Trash2 className="h-3.5 w-3.5 text-destructive pointer-coarse:h-4 pointer-coarse:w-4" />
                      </Button>
                    </div>
                  </div>
                  {members.length === 0 ? (
                    <p className="mb-3 text-xs text-muted-foreground">ยังไม่มีช่างในทีมนี้</p>
                  ) : (
                    <ul className="mb-3 space-y-1.5 pointer-coarse:space-y-0.5">
                      {members.map((t) => {
                        const leads = team.leader_id === t.id;
                        return (
                          <li key={t.id} className="flex items-center gap-2 text-sm">
                            <TechBadge t={t} small />
                            <span
                              className={cn(
                                "min-w-0 flex-1 truncate",
                                !t.active && "text-muted-foreground"
                              )}
                            >
                              {techLabel(t)}
                              {!t.active ? " · พักงาน" : ""}
                            </span>
                            <span
                              className={cn(
                                "shrink-0 text-xs",
                                leads ? "font-medium text-foreground" : "text-muted-foreground"
                              )}
                            >
                              {leads ? "หัวหน้าทีม" : "ลูกทีม"}
                            </span>
                            <button
                              type="button"
                              onClick={() => makeLeader(team.id, leads ? null : t.id)}
                              disabled={pending || (!leads && !t.active)}
                              aria-pressed={leads}
                              title={leads ? "ยกเลิกการเป็นหัวหน้าทีม" : "ตั้งเป็นหัวหน้าทีม"}
                              aria-label={
                                leads
                                  ? `ยกเลิก ${t.name} จากการเป็นหัวหน้าทีม`
                                  : `ตั้ง ${t.name} เป็นหัวหน้าทีม`
                              }
                              className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-muted hover:text-amber-500 active:bg-border/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 aria-pressed:text-amber-500 pointer-coarse:h-11 pointer-coarse:w-11"
                            >
                              <Crown
                                className={cn(
                                  "h-3.5 w-3.5 pointer-coarse:h-4 pointer-coarse:w-4",
                                  leads && "fill-current"
                                )}
                              />
                            </button>
                            <button
                              type="button"
                              onClick={() => setMember(team.id, t.id, false)}
                              disabled={pending}
                              title="เอาออกจากทีม"
                              aria-label={`เอา ${t.name} ออกจากทีม`}
                              className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-muted hover:text-destructive active:bg-border/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 pointer-coarse:-mr-2 pointer-coarse:h-11 pointer-coarse:w-11"
                            >
                              <X className="h-3.5 w-3.5 pointer-coarse:h-4 pointer-coarse:w-4" />
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                  {members.length > 0 && !team.leader_id ? (
                    <p className="mb-3 text-xs text-muted-foreground">
                      ยังไม่มีหัวหน้าทีม — กดมงกุฎหลังชื่อช่างเพื่อตั้ง จึงจะจ่ายงานให้ทั้งทีมได้
                    </p>
                  ) : null}
                  <div className="mt-auto">
                    <Combobox
                      value=""
                      onChange={(id) => {
                        if (id) setMember(team.id, id, true);
                      }}
                      options={candidates}
                      placeholder="+ เพิ่มช่างเข้าทีม…"
                      emptyText="ไม่มีช่างให้เพิ่ม"
                      allowClear={false}
                      disabled={pending}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}
        {teams.length > 0 && teamless.length > 0 ? (
          <p className="mt-3 break-words text-xs text-muted-foreground">
            {NO_TEAM} {teamless.length} คน: {teamless.map((t) => t.nickname || t.name).join(", ")}
          </p>
        ) : null}
      </section>

      {/* The container the list measures itself against: cards while it is
          narrow or under a thumb, the table otherwise. It ends before the
          dialogs, which must stay free to cover the screen. */}
      <div className="@container">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <div className="relative w-full sm:min-w-[11rem] sm:max-w-xs sm:flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="ค้นหาช่าง…"
              aria-label="ค้นหาช่าง"
              enterKeyHint="search"
              className="pl-9"
            />
          </div>
          {technicians.length ? <DataTableSortSelect table={table} /> : null}
          <DataTableFilterToggle table={table} />
        </div>

        {technicians.length === 0 ? (
          <EmptyState
            icon={HardHat}
            title="ยังไม่มีช่าง"
            description="สร้างผู้ใช้ที่มีบทบาท Technician หรือ Project Engineer ที่หน้าผู้ใช้ (แอดมิน) — ช่างจะขึ้นที่หน้านี้เองเมื่อเปิดหน้าครั้งถัดไป"
          />
        ) : (
          <>
            <DataTableCardFilters table={table} sourceRows={technicians} />
            <div className={listCardsClass}>
              {table.rows.map((t) => {
                const inTeams = teamsOf(t.id);
                return (
                  <ListCard
                    key={t.id}
                    // To their record: jobs accepted and declined.
                    href={`/technicians/${t.id}`}
                    leading={<TechBadge t={t} />}
                    title={t.name}
                    badges={
                      <>
                        {t.active ? (
                          <Badge tone="success">ใช้งาน</Badge>
                        ) : (
                          <Badge tone="muted">พักงาน</Badge>
                        )}
                        {projectEngineers.includes(t.id) ? (
                          <Badge tone="info">Project Engineer</Badge>
                        ) : null}
                        {inTeams.map((x) => (
                          <Badge key={x.id} tone="info">
                            {x.name}
                          </Badge>
                        ))}
                        {t.zones?.map((z) => (
                          <Badge key={z} tone="muted" title={zoneLabel(z)}>
                            เขต {z}
                          </Badge>
                        ))}
                      </>
                    }
                    meta={
                      <>
                        {t.skills?.length ? <span>ความชำนาญ: {t.skills.join(" · ")}</span> : null}
                        {t.certifications?.length ? (
                          <span>ใบเซอร์: {t.certifications.join(" · ")}</span>
                        ) : null}
                        {t.phone ? (
                          <span className="flex items-center gap-1.5">
                            <Phone className="h-3.5 w-3.5 shrink-0" />
                            <span className="whitespace-nowrap">{t.phone}</span>
                          </span>
                        ) : null}
                        {t.email ? (
                          // Broken across lines rather than cut short: the
                          // table shows the whole address, so the card does too.
                          <span className="flex min-w-0 items-start gap-1.5">
                            <Mail className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                            <span className="min-w-0 [overflow-wrap:anywhere]">{t.email}</span>
                          </span>
                        ) : null}
                      </>
                    }
                    actions={
                      <>
                        <Button
                          variant="ghost"
                          size="icon"
                          title="แก้ไข"
                          aria-label={`แก้ไข ${t.name}`}
                          onClick={() => openEdit(t)}
                        >
                          <Pencil className="h-4 w-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          title="ลบ"
                          aria-label={`ลบ ${t.name}`}
                          onClick={() => remove(t)}
                        >
                          <Trash2 className="h-4 w-4 text-destructive" />
                        </Button>
                      </>
                    }
                  />
                );
              })}
              <DataTableCardsFooter table={table} />
            </div>

            {/* Names and numbers stay on one line, so where the table is
                narrower than its columns it scrolls sideways rather than
                cutting one off. */}
            <DataTableFrame table={table} className={listTableClass} tableClassName="min-w-[56rem]">
              <DataTableHead
                table={table}
                sourceRows={technicians}
                headClassName="uppercase tracking-wide"
              />
              <tbody>
                {table.rows.map((t) => (
                  <tr
                    key={t.id}
                    className="group border-b border-border last:border-0 hover:bg-muted/30"
                  >
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-3">
                        <TechBadge t={t} />
                        <div className="whitespace-nowrap">
                          {/* To their record: jobs accepted and declined. */}
                          <Link
                            href={`/technicians/${t.id}`}
                            // On a touch screen wide enough for the table, the
                            // target is the row's height, not the line's.
                            className="relative rounded-sm font-medium hover:text-primary hover:underline active:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:after:absolute pointer-coarse:after:inset-x-0 pointer-coarse:after:-inset-y-3"
                          >
                            {t.name}
                          </Link>
                          {t.nickname ? (
                            <div className="text-xs text-muted-foreground">({t.nickname})</div>
                          ) : null}
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      {teamsOf(t.id).length ? (
                        <div className="flex flex-wrap gap-1">
                          {teamsOf(t.id).map((x) => (
                            <Badge key={x.id} tone="info" className="whitespace-nowrap">
                              {x.name}
                            </Badge>
                          ))}
                        </div>
                      ) : projectEngineers.includes(t.id) ? (
                        <Badge tone="info" className="whitespace-nowrap">
                          Project Engineer
                        </Badge>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      {t.zones?.length ? (
                        <div className="flex flex-wrap gap-1">
                          {t.zones.map((z) => (
                            <Badge key={z} tone="muted" title={zoneLabel(z)}>
                              {z}
                            </Badge>
                          ))}
                        </div>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      {t.skills && t.skills.length ? (
                        <div className="flex flex-wrap gap-1">
                          {t.skills.map((s) => (
                            <Badge key={s} tone="primary" className="whitespace-normal">
                              {s}
                            </Badge>
                          ))}
                        </div>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      {t.certifications && t.certifications.length ? (
                        <div className="flex flex-wrap gap-1">
                          {t.certifications.map((c) => (
                            // A certificate's name is typed in freely and can
                            // run long, so this one may break inside the pill.
                            <Badge key={c} tone="warning" className="whitespace-normal">
                              {c}
                            </Badge>
                          ))}
                        </div>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-muted-foreground">
                      <div className="flex flex-col gap-0.5 text-xs">
                        {t.phone ? (
                          <span className="inline-flex items-center gap-1">
                            <Phone className="h-3 w-3" /> {t.phone}
                          </span>
                        ) : null}
                        {t.email ? (
                          <span className="inline-flex items-center gap-1">
                            <Mail className="h-3 w-3" /> {t.email}
                          </span>
                        ) : null}
                        {!t.phone && !t.email ? "—" : null}
                      </div>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3">
                      {t.active ? (
                        <Badge tone="success">ใช้งาน</Badge>
                      ) : (
                        <Badge tone="muted">พักงาน</Badge>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <div className="row-actions flex justify-end gap-1">
                        <Button
                          variant="ghost"
                          size="icon"
                          title="แก้ไข"
                          aria-label={`แก้ไข ${t.name}`}
                          onClick={() => openEdit(t)}
                        >
                          <Pencil className="h-4 w-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          title="ลบ"
                          aria-label={`ลบ ${t.name}`}
                          onClick={() => remove(t)}
                        >
                          <Trash2 className="h-4 w-4 text-destructive" />
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
                <DataTableNoMatch table={table} />
              </tbody>
            </DataTableFrame>
          </>
        )}
      </div>

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="แก้ไขช่าง"
      >
        <form ref={formRef} onSubmit={submit} className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1fr)_140px]">
            <div>
              <Label htmlFor="name">ชื่อ-นามสกุล *</Label>
              <Input
                id="name"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                required
                autoFocus
              />
            </div>
            <div>
              <Label htmlFor="nickname">ชื่อเล่น</Label>
              <Input
                id="nickname"
                value={form.nickname}
                onChange={(e) => setForm({ ...form, nickname: e.target.value })}
                placeholder="ต้อง"
              />
            </div>
          </div>
          <div>
            <div className="mb-1.5 flex items-center justify-between gap-2">
              <Label className="mb-0">สีประจำตัว</Label>
              <div className="flex items-center gap-2">
                {editing ? (
                  <TechBadge
                    t={{ ...editing, nickname: form.nickname || null, name: form.name }}
                    color={form.color}
                    small
                  />
                ) : null}
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    pickColor(
                      randomTechColor(
                        technicians.filter((x) => x.id !== editing?.id).map((x) => x.color)
                      )
                    )
                  }
                >
                  <Shuffle className="h-3.5 w-3.5" /> สุ่ม
                </Button>
              </div>
            </div>
            {/* Ten to a row at every width: each row is one hue, dark to light. */}
            <div className="grid grid-cols-10 gap-1" role="radiogroup" aria-label="สีประจำตัว">
              {TECH_COLORS.map((c) => {
                const on = form.color === c;
                const owner = technicians.find((x) => x.id !== editing?.id && x.color === c);
                return (
                  <button
                    type="button"
                    key={c}
                    role="radio"
                    aria-checked={on}
                    aria-label={c}
                    title={owner ? `${c} — ${owner.nickname || owner.name} ใช้อยู่` : c}
                    onClick={() => pickColor(c)}
                    className={cn(
                      "relative aspect-square rounded-md transition-transform hover:scale-110 active:scale-95",
                      "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card",
                      on && "ring-2 ring-foreground ring-offset-2 ring-offset-card"
                    )}
                    style={{ backgroundColor: c }}
                  >
                    {/* A colour someone else already has gets a dot, so two
                        people are not handed the same one by accident. */}
                    {owner && !on ? (
                      <span
                        className="absolute inset-0 m-auto h-1.5 w-1.5 rounded-full"
                        style={{ backgroundColor: textOn(c) }}
                      />
                    ) : null}
                  </button>
                );
              })}
            </div>
            <p className="mt-1.5 text-xs text-muted-foreground">
              จุดบนสี = มีช่างคนอื่นใช้อยู่แล้ว
            </p>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <Label htmlFor="phone">โทรศัพท์</Label>
              <Input
                id="phone"
                type="tel"
                inputMode="tel"
                autoComplete="off"
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
              />
            </div>
            <div>
              <Label htmlFor="email">อีเมล</Label>
              <Input
                id="email"
                type="email"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
              />
            </div>
          </div>
          {/* Both sets of chips wrap rather than swipe: these are answers to
              tick, and every one of them has to be in sight to be ticked. */}
          <div>
            <Label id="skills_label">ความชำนาญ (เลือกได้หลายอย่าง)</Label>
            <div role="group" aria-labelledby="skills_label" className="flex flex-wrap gap-2">
              {SKILLS.map((s) => (
                <Chip key={s} active={form.skills.includes(s)} onClick={() => toggleSkill(s)}>
                  {s}
                </Chip>
              ))}
            </div>
          </div>
          <div>
            <Label id="certs_label" className="flex items-center gap-1.5">
              <ShieldCheck className="h-4 w-4 text-amber-600 dark:text-amber-400" /> ใบเซอร์
              (เลือกได้หลายใบ)
            </Label>
            <div role="group" aria-labelledby="certs_label" className="flex flex-wrap gap-2">
              {CERTS.map((c) => {
                const on = form.certifications.includes(c);
                return (
                  <Chip
                    key={c}
                    active={on}
                    onClick={() => toggleCert(c)}
                    className={on ? CERT_ON : undefined}
                  >
                    {c}
                  </Chip>
                );
              })}
            </div>
            {/* Custom certs not in the preset list. */}
            {form.certifications.filter((c) => !CERTS.includes(c)).length ? (
              <div className="mt-2 flex flex-wrap gap-2">
                {form.certifications
                  .filter((c) => !CERTS.includes(c))
                  .map((c) => (
                    <span
                      key={c}
                      className={cn(
                        "inline-flex min-h-8 max-w-full items-center gap-1 rounded-full border py-0.5 pl-3 pr-1 text-xs font-medium pointer-coarse:min-h-10 pointer-coarse:text-sm",
                        CERT_ON
                      )}
                    >
                      <span className="min-w-0 break-words">{c}</span>
                      <button
                        type="button"
                        onClick={() => removeCert(c)}
                        aria-label={`ลบ ${c}`}
                        title="ลบ"
                        // Under a thumb, as big as the pill allows; the rest of
                        // the target is an unseen margin round it.
                        className="relative inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full transition-colors hover:bg-black/15 active:bg-black/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white pointer-coarse:h-9 pointer-coarse:w-9 pointer-coarse:after:absolute pointer-coarse:after:-inset-1"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </span>
                  ))}
              </div>
            ) : null}
            <div className="mt-2 flex gap-2">
              <Input
                value={customCert}
                onChange={(e) => setCustomCert(e.target.value)}
                placeholder="เพิ่มใบเซอร์อื่น…"
                aria-label="เพิ่มใบเซอร์อื่น"
                enterKeyHint="done"
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    addCustomCert();
                  }
                }}
              />
              <Button
                type="button"
                variant="secondary"
                className="shrink-0"
                onClick={addCustomCert}
                disabled={!customCert.trim()}
              >
                <Plus className="h-4 w-4" /> เพิ่ม
              </Button>
            </div>
          </div>
          <div>
            <Label id="teams_label">ทีม (อยู่ได้หลายทีม)</Label>
            {editing && projectEngineers.includes(editing.id) ? (
              <p className="text-sm text-muted-foreground">
                Project Engineer ไม่อยู่ในทีมช่าง — มอบหมายงานโครงการได้ที่เมนู มอบหมาย Site-Duty
              </p>
            ) : teams.length ? (
              <div role="group" aria-labelledby="teams_label" className="flex flex-wrap gap-2">
                {teams.map((team) => (
                  <Chip
                    key={team.id}
                    active={form.team_ids.includes(team.id)}
                    onClick={() => toggleTeam(team.id)}
                  >
                    {team.name}
                  </Chip>
                ))}
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">ยังไม่มีทีมให้เลือก</p>
            )}
          </div>
          <div>
            <Label id="zones_label">ช่างเขต (ดูแลได้หลายเขต)</Label>
            <div role="group" aria-labelledby="zones_label" className="flex flex-wrap gap-2">
              {REGIONS.map((z) => (
                <Chip
                  key={z.value}
                  active={form.zones.includes(z.value)}
                  onClick={() => toggleZone(z.value)}
                >
                  {z.label}
                </Chip>
              ))}
            </div>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <Label htmlFor="active">สถานะ</Label>
              <Select
                id="active"
                value={form.active}
                onChange={(e) => setForm({ ...form, active: e.target.value })}
              >
                <option value="true">ใช้งาน</option>
                <option value="false">พักงาน</option>
              </Select>
            </div>
          </div>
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
              {pending ? "กำลังบันทึก…" : "บันทึกการแก้ไข"}
            </Button>
          </ModalFooter>
        </form>
      </Modal>

      <Modal
        open={teamForm !== null}
        onClose={() => setTeamForm(null)}
        title={teamForm?.id ? "เปลี่ยนชื่อทีม" : "เพิ่มทีม"}
      >
        <form onSubmit={submitTeam} className="space-y-4">
          <div>
            <Label htmlFor="team_name">ชื่อทีม *</Label>
            <Input
              id="team_name"
              value={teamForm?.name ?? ""}
              onChange={(e) => setTeamForm((f) => (f ? { ...f, name: e.target.value } : f))}
              placeholder="ทีม A"
              maxLength={60}
              required
              autoFocus
            />
          </div>
          <ModalFooter>
            {teamError ? (
              <p role="alert" className="text-destructive">
                {teamError}
              </p>
            ) : null}
            <Button type="button" variant="secondary" onClick={() => setTeamForm(null)}>
              ยกเลิก
            </Button>
            <Button type="submit" disabled={pending || !teamForm?.name.trim()}>
              {pending ? "กำลังบันทึก…" : "บันทึก"}
            </Button>
          </ModalFooter>
        </form>
      </Modal>
    </div>
  );
}
