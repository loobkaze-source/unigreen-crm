"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  FileBarChart,
  HardHat,
  Mail,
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
import type { Technician, TechnicianTeam } from "@/lib/database.types";
import { PageHeader } from "@/components/app/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Modal } from "@/components/ui/modal";
import { Combobox } from "@/components/ui/combobox";
import { EmptyState } from "@/components/ui/empty-state";
import {
  useDataTable,
  DataTablePager,
  DataTableHead,
  DataTableNoMatch,
  DataTableFilterToggle,
  type ColumnDef,
} from "@/components/ui/data-table";
import { cn, initials } from "@/lib/utils";
import { TECH_COLORS, randomTechColor, techColor, textOn } from "@/lib/technician-colors";
import {
  saveTechnician,
  deleteTechnician,
  saveTeam,
  deleteTeam,
  setTechnicianTeam,
} from "./actions";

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

const EMPTY = {
  name: "",
  nickname: "",
  email: "",
  phone: "",
  skills: [] as string[],
  certifications: [] as string[],
  active: "true",
  team_id: "",
  color: "",
};

const NO_TEAM = "ยังไม่มีทีม";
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
  isAdmin = false,
}: {
  technicians: Technician[];
  teams: TechnicianTeam[];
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

  const teamName = useMemo(() => {
    const m = new Map(teams.map((t) => [t.id, t.name]));
    return (id: string | null) => (id ? m.get(id) : undefined);
  }, [teams]);
  const membersOf = useMemo(() => {
    const m = new Map<string, Technician[]>();
    for (const t of technicians) {
      if (!t.team_id) continue;
      const arr = m.get(t.team_id) ?? [];
      arr.push(t);
      m.set(t.team_id, arr);
    }
    for (const arr of m.values()) arr.sort((a, b) => a.name.localeCompare(b.name, "th"));
    return m;
  }, [technicians]);
  // A team_id that points at no listed team counts as no team.
  const teamless = useMemo(
    () => technicians.filter((t) => !teamName(t.team_id)),
    [technicians, teamName]
  );

  function submitTeam(e: React.FormEvent) {
    e.preventDefault();
    if (!teamForm) return;
    setTeamError(null);
    startTransition(async () => {
      const res = await saveTeam(teamForm);
      if (!res.ok) return setTeamError(res.error);
      setTeamForm(null);
      router.refresh();
    });
  }
  function removeTeam(team: TechnicianTeam) {
    const n = membersOf.get(team.id)?.length ?? 0;
    const msg = n
      ? `ลบ "${team.name}"? ช่าง ${n} คนในทีมจะยังอยู่ แต่จะกลายเป็น "${NO_TEAM}"`
      : `ลบ "${team.name}"?`;
    if (!confirm(msg)) return;
    startTransition(async () => {
      const res = await deleteTeam(team.id);
      if (!res.ok) alert(res.error);
      else router.refresh();
    });
  }
  function moveToTeam(techId: string, teamId: string | null) {
    startTransition(async () => {
      const res = await setTechnicianTeam(techId, teamId);
      if (!res.ok) alert(res.error);
      else router.refresh();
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
        sortAccessor: (t) => teamName(t.team_id) ?? null,
        filter: { kind: "select", accessor: (t) => teamName(t.team_id) ?? NO_TEAM },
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
    [teamName]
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
      team_id: teamName(t.team_id) ? (t.team_id as string) : "",
      color: techColor(t),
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
        team_id: form.team_id || null,
        color: form.color || undefined,
      });
      if (!res.ok) return setError(res.error);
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
    setForm((f) => ({
      ...f,
      skills: f.skills.includes(s)
        ? f.skills.filter((x) => x !== s)
        : [...f.skills, s],
    }));
  }
  function toggleCert(c: string) {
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
    setForm((f) => ({ ...f, certifications: f.certifications.filter((x) => x !== c) }));
  }

  return (
    <div>
      <PageHeader title="กองช่าง" subtitle="ทีมช่างเทคนิคสำหรับงานบริการภาคสนาม — จัดช่างเข้าทีม">
        {isAdmin ? (
          <Link
            href="/technicians/report"
            className="inline-flex h-9 items-center gap-2 rounded-md border border-border bg-card px-4 text-sm font-medium shadow-sm hover:bg-muted"
          >
            <FileBarChart className="h-4 w-4 text-primary" /> รายงานการทำงาน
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

      {/* Teams: each crew and who is in it. */}
      <section className="mb-6">
        {teams.length === 0 ? (
          <div className="rounded-lg border border-dashed border-border px-4 py-6 text-center text-sm text-muted-foreground">
            ยังไม่มีทีม — กด &ldquo;เพิ่มทีม&rdquo; เพื่อสร้างทีม เช่น ทีม A, ทีม B แล้วใส่ช่างเข้าทีม
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
            {teams.map((team) => {
              const members = membersOf.get(team.id) ?? [];
              const candidates = technicians
                .filter((t) => t.team_id !== team.id)
                .sort((a, b) => a.name.localeCompare(b.name, "th"))
                .map((t) => ({
                  value: t.id,
                  label: techLabel(t),
                  hint: teamName(t.team_id) ? `ย้ายจาก ${teamName(t.team_id)}` : NO_TEAM,
                }));
              return (
                <div
                  key={team.id}
                  className="flex flex-col rounded-lg border border-border bg-card p-4 shadow-sm"
                >
                  <div className="mb-3 flex items-center gap-2">
                    <UsersRound className="h-4 w-4 shrink-0 text-primary" />
                    <span className="truncate font-medium">{team.name}</span>
                    <span className="rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">
                      {members.length}
                    </span>
                    <div className="ml-auto flex">
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7"
                        title="เปลี่ยนชื่อทีม"
                        onClick={() => {
                          setTeamError(null);
                          setTeamForm({ id: team.id, name: team.name });
                        }}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7"
                        title="ลบทีม"
                        onClick={() => removeTeam(team)}
                        disabled={pending}
                      >
                        <Trash2 className="h-3.5 w-3.5 text-destructive" />
                      </Button>
                    </div>
                  </div>
                  {members.length === 0 ? (
                    <p className="mb-3 text-xs text-muted-foreground">ยังไม่มีช่างในทีมนี้</p>
                  ) : (
                    <ul className="mb-3 space-y-1.5">
                      {members.map((t) => (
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
                          <button
                            type="button"
                            onClick={() => moveToTeam(t.id, null)}
                            disabled={pending}
                            title="เอาออกจากทีม"
                            aria-label={`เอา ${t.name} ออกจากทีม`}
                            className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-destructive disabled:opacity-50"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                  <div className="mt-auto">
                    <Combobox
                      value=""
                      onChange={(id) => {
                        if (id) moveToTeam(id, team.id);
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
          <p className="mt-3 text-xs text-muted-foreground">
            {NO_TEAM} {teamless.length} คน: {teamless.map((t) => t.nickname || t.name).join(", ")}
          </p>
        ) : null}
      </section>

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="relative max-w-xs flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="ค้นหาช่าง…"
            className="pl-9"
          />
        </div>
        <DataTableFilterToggle table={table} />
      </div>

      {technicians.length === 0 ? (
        <EmptyState
          icon={HardHat}
          title="ยังไม่มีช่าง"
          description="สร้างผู้ใช้ที่มีบทบาท Technician ที่หน้าผู้ใช้ (แอดมิน) — ช่างจะขึ้นที่หน้านี้เองเมื่อเปิดหน้าครั้งถัดไป"
        />
      ) : (
        // Names and numbers stay on one line, so on a narrow screen the table
        // scrolls sideways rather than cutting a column off.
        <div className="overflow-x-auto rounded-lg border border-border bg-card shadow-sm">
          <table className="w-full text-sm">
            <DataTableHead
              table={table}
              sourceRows={technicians}
              headClassName="whitespace-nowrap uppercase tracking-wide"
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
                          className="font-medium hover:text-primary hover:underline"
                        >
                          {t.name}
                        </Link>
                        {t.nickname ? (
                          <div className="text-xs text-muted-foreground">({t.nickname})</div>
                        ) : null}
                      </div>
                    </div>
                  </td>
                  <td className="whitespace-nowrap px-4 py-3">
                    {teamName(t.team_id) ? (
                      <Badge tone="info">{teamName(t.team_id)}</Badge>
                    ) : (
                      <span className="text-muted-foreground">—</span>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    {t.skills && t.skills.length ? (
                      <div className="flex flex-wrap gap-1">
                        {t.skills.map((s) => (
                          <Badge key={s} tone="primary">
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
                          <Badge key={c} tone="warning">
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
                    <div className="flex justify-end gap-1 transition-opacity md:opacity-0 md:group-hover:opacity-100">
                      <Button variant="ghost" size="icon" onClick={() => openEdit(t)}>
                        <Pencil className="h-4 w-4" />
                      </Button>
                      <Button variant="ghost" size="icon" onClick={() => remove(t)}>
                        <Trash2 className="h-4 w-4 text-destructive" />
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
              <DataTableNoMatch table={table} />
            </tbody>
          </table>
          <DataTablePager table={table} />
        </div>
      )}

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="แก้ไขช่าง"
      >
        <form onSubmit={submit} className="space-y-4">
          {error ? (
            <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">
              {error}
            </p>
          ) : null}
          <div className="grid grid-cols-[1fr_140px] gap-3">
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
                    setForm({
                      ...form,
                      color: randomTechColor(
                        technicians.filter((x) => x.id !== editing?.id).map((x) => x.color)
                      ),
                    })
                  }
                >
                  <Shuffle className="h-3.5 w-3.5" /> สุ่ม
                </Button>
              </div>
            </div>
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
                    onClick={() => setForm({ ...form, color: c })}
                    className={cn(
                      "relative aspect-square rounded-md transition-transform hover:scale-110",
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
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label htmlFor="phone">โทรศัพท์</Label>
              <Input
                id="phone"
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
              />
            </div>
            <div>
              <Label htmlFor="email">อีเมล</Label>
              <Input
                id="email"
                type="email"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
              />
            </div>
          </div>
          <div>
            <Label>ความชำนาญ (เลือกได้หลายอย่าง)</Label>
            <div className="flex flex-wrap gap-2">
              {SKILLS.map((s) => {
                const on = form.skills.includes(s);
                return (
                  <button
                    type="button"
                    key={s}
                    onClick={() => toggleSkill(s)}
                    className={cn(
                      "rounded-full border px-3 py-1 text-xs font-medium transition-colors",
                      on
                        ? "border-primary bg-primary text-white"
                        : "border-border bg-card text-muted-foreground hover:bg-muted"
                    )}
                  >
                    {s}
                  </button>
                );
              })}
            </div>
          </div>
          <div>
            <Label className="flex items-center gap-1.5">
              <ShieldCheck className="h-4 w-4 text-amber-600" /> ใบเซอร์ (เลือกได้หลายใบ)
            </Label>
            <div className="flex flex-wrap gap-2">
              {CERTS.map((c) => {
                const on = form.certifications.includes(c);
                return (
                  <button
                    type="button"
                    key={c}
                    onClick={() => toggleCert(c)}
                    className={cn(
                      "rounded-full border px-3 py-1 text-xs font-medium transition-colors",
                      on
                        ? "border-amber-500 bg-amber-500 text-white"
                        : "border-border bg-card text-muted-foreground hover:bg-muted"
                    )}
                  >
                    {c}
                  </button>
                );
              })}
            </div>
            {/* Custom certs not in the preset list. */}
            {form.certifications.filter((c) => !CERTS.includes(c)).length ? (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {form.certifications
                  .filter((c) => !CERTS.includes(c))
                  .map((c) => (
                    <span
                      key={c}
                      className="inline-flex items-center gap-1 rounded-full border border-amber-500 bg-amber-500 px-3 py-1 text-xs font-medium text-white"
                    >
                      {c}
                      <button type="button" onClick={() => removeCert(c)} aria-label="ลบ">
                        <X className="h-3 w-3" />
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
                onClick={addCustomCert}
                disabled={!customCert.trim()}
              >
                <Plus className="h-4 w-4" /> เพิ่ม
              </Button>
            </div>
          </div>
          <div>
            <Label htmlFor="team_id">ทีม</Label>
            <Select
              id="team_id"
              value={form.team_id}
              onChange={(e) => setForm({ ...form, team_id: e.target.value })}
            >
              <option value="">— {NO_TEAM} —</option>
              {teams.map((team) => (
                <option key={team.id} value={team.id}>
                  {team.name}
                </option>
              ))}
            </Select>
          </div>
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
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setOpen(false)}>
              ยกเลิก
            </Button>
            <Button type="submit" disabled={pending}>
              {pending ? "กำลังบันทึก…" : "บันทึกการแก้ไข"}
            </Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={teamForm !== null}
        onClose={() => setTeamForm(null)}
        title={teamForm?.id ? "เปลี่ยนชื่อทีม" : "เพิ่มทีม"}
      >
        <form onSubmit={submitTeam} className="space-y-4">
          {teamError ? (
            <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{teamError}</p>
          ) : null}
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
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setTeamForm(null)}>
              ยกเลิก
            </Button>
            <Button type="submit" disabled={pending || !teamForm?.name.trim()}>
              {pending ? "กำลังบันทึก…" : "บันทึก"}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
