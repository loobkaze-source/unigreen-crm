"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ArrowRightLeft, Pencil, Plus, Search, Trash2, UserPlus } from "lucide-react";
import type { Lead, LeadStatus } from "@/lib/database.types";
import { PageHeader } from "@/components/app/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Chip, ChipRow } from "@/components/ui/chip";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Modal, ModalFooter } from "@/components/ui/modal";
import { EmptyState } from "@/components/ui/empty-state";
import {
  useDataTable,
  DataTableCardFilters,
  DataTableCardsFooter,
  DataTableFilterToggle,
  DataTableFrame,
  DataTableHead,
  DataTableNoMatch,
  DataTableSortSelect,
  ListCard,
  listCardsClass,
  listTableClass,
  type ColumnDef,
} from "@/components/ui/data-table";
import { formatCurrency } from "@/lib/utils";
import { saveLead, deleteLead, convertLead } from "./actions";

// The app-wide meaning of each colour: grey for not started, blue for open,
// amber for the one that is waiting on someone (a qualified lead is waiting to
// be converted), red for the dead end, green for done.
type Tone = "muted" | "info" | "warning" | "danger" | "success";
const STATUS: { value: LeadStatus; label: string; tone: Tone }[] = [
  { value: "new", label: "ใหม่", tone: "muted" },
  { value: "contacted", label: "ติดต่อแล้ว", tone: "info" },
  { value: "qualified", label: "ผ่านคุณสมบัติ", tone: "warning" },
  { value: "unqualified", label: "ไม่ผ่านคุณสมบัติ", tone: "danger" },
  { value: "converted", label: "แปลงแล้ว", tone: "success" },
];
const statusMeta = (s: LeadStatus) => STATUS.find((x) => x.value === s)!;

const EMPTY = {
  name: "",
  company_name: "",
  email: "",
  phone: "",
  source: "",
  status: "new" as LeadStatus,
  value: "",
  notes: "",
};

export function LeadsView({ leads }: { leads: Lead[] }) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<LeadStatus | "all">("all");
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Lead | null>(null);
  const [form, setForm] = useState(EMPTY);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return leads.filter((l) => {
      if (statusFilter !== "all" && l.status !== statusFilter) return false;
      if (!q) return true;
      // Source and phone too: a card prints both, and a search that cannot
      // find what is on screen reads as broken.
      return (
        l.name.toLowerCase().includes(q) ||
        (l.company_name || "").toLowerCase().includes(q) ||
        (l.email || "").toLowerCase().includes(q) ||
        (l.phone || "").toLowerCase().includes(q) ||
        (l.source || "").toLowerCase().includes(q)
      );
    });
  }, [leads, query, statusFilter]);

  const columns = useMemo<ColumnDef<Lead>[]>(
    () => [
      {
        key: "name",
        header: "ลูกค้ามุ่งหวัง",
        sortAccessor: (l) => l.name,
        filter: { kind: "text", accessor: (l) => [l.name, l.company_name, l.email].filter(Boolean).join(" ") },
      },
      {
        key: "status",
        header: "สถานะ",
        sortAccessor: (l) => l.status,
      }, // filtered via the status chips above
      {
        key: "source",
        header: "แหล่งที่มา",
        sortAccessor: (l) => l.source,
        filter: { kind: "text", accessor: (l) => l.source },
      },
      {
        key: "value",
        header: "มูลค่า",
        className: "text-right",
        sortAccessor: (l) => l.value,
      },
      { key: "_actions", header: "" },
    ],
    []
  );
  const table = useDataTable(filtered, columns, {
    initialSort: { key: "value", dir: "desc" },
  });

  function openCreate() {
    setEditing(null);
    setForm(EMPTY);
    setError(null);
    setOpen(true);
  }

  function openEdit(l: Lead) {
    setEditing(l);
    setForm({
      name: l.name,
      company_name: l.company_name || "",
      email: l.email || "",
      phone: l.phone || "",
      source: l.source || "",
      status: l.status,
      value: l.value != null ? String(l.value) : "",
      notes: l.notes || "",
    });
    setError(null);
    setOpen(true);
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    startTransition(async () => {
      const res = await saveLead({ id: editing?.id, ...form });
      if (!res.ok) return setError(res.error);
      setOpen(false);
      router.refresh();
    });
  }

  function remove(l: Lead) {
    if (pending) return;
    if (!confirm(`ลบลูกค้ามุ่งหวัง "${l.name}"?`)) return;
    startTransition(async () => {
      const res = await deleteLead(l.id);
      if (!res.ok) alert(res.error);
      else router.refresh();
    });
  }

  function convert(l: Lead) {
    if (pending) return;
    if (
      !confirm(
        `แปลง "${l.name}" เป็นผู้ติดต่อและดีลใหม่? ` +
          (l.company_name ? `และจะสร้างบริษัท "${l.company_name}" ให้ด้วย` : "")
      )
    )
      return;
    startTransition(async () => {
      const res = await convertLead(l.id);
      if (!res.ok) alert(res.error);
      else router.push("/deals");
    });
  }

  return (
    <div>
      <PageHeader
        title="ลูกค้ามุ่งหวัง"
        subtitle="ผู้สนใจที่เข้ามาเพื่อคัดกรองและแปลงเป็นดีล"
      >
        {/* The full label is too wide to share a phone's title row. */}
        <Button onClick={openCreate} aria-label="เพิ่มลูกค้ามุ่งหวัง">
          <Plus className="h-4 w-4" />
          <span className="sm:hidden">เพิ่ม</span>
          <span className="hidden sm:inline">เพิ่มลูกค้ามุ่งหวัง</span>
        </Button>
      </PageHeader>

      {/* Around the toolbar and the list only: the dialog further down covers
          the screen, and inside a container it would be fixed to this box. */}
      <div className="@container">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <div className="relative w-full sm:min-w-[11rem] sm:max-w-xs sm:flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="ค้นหาลูกค้ามุ่งหวัง…"
              aria-label="ค้นหาลูกค้ามุ่งหวัง"
              enterKeyHint="search"
              className="pl-9"
            />
          </div>
          <DataTableSortSelect table={table} />
          <DataTableFilterToggle table={table} />
        </div>

        <ChipRow className="mb-3" aria-label="สถานะ">
          <Chip active={statusFilter === "all"} onClick={() => setStatusFilter("all")}>
            ทั้งหมด
          </Chip>
          {STATUS.map((s) => (
            <Chip
              key={s.value}
              active={statusFilter === s.value}
              onClick={() => setStatusFilter(s.value)}
            >
              {s.label}
            </Chip>
          ))}
        </ChipRow>

        {leads.length === 0 ? (
          <EmptyState
            icon={UserPlus}
            title="ยังไม่มีลูกค้ามุ่งหวัง"
            description="เพิ่มลูกค้ามุ่งหวังรายแรกแล้วเริ่มคัดกรอง"
            action={
              <Button onClick={openCreate}>
                <Plus className="h-4 w-4" /> เพิ่มลูกค้ามุ่งหวัง
              </Button>
            }
          />
        ) : (
          <>
            <DataTableCardFilters table={table} sourceRows={leads} />
            {/* A lead has no page of its own: the card opens the form. */}
            <div className={listCardsClass}>
              {table.rows.map((l) => {
                const meta = statusMeta(l.status);
                const who = [l.company_name, l.email].filter(Boolean).join(" · ");
                return (
                  <ListCard
                    key={l.id}
                    onClick={() => openEdit(l)}
                    title={l.name}
                    badges={<Badge tone={meta.tone}>{meta.label}</Badge>}
                    meta={
                      who || l.phone || l.source ? (
                        <>
                          {who ? <span>{who}</span> : null}
                          {l.phone ? <span>{l.phone}</span> : null}
                          {l.source ? <span>แหล่งที่มา: {l.source}</span> : null}
                        </>
                      ) : undefined
                    }
                    footer={
                      l.value != null ? (
                        <span className="whitespace-nowrap text-sm font-medium tabular-nums text-foreground">
                          {formatCurrency(l.value)}
                        </span>
                      ) : undefined
                    }
                    actions={
                      <>
                        {l.status !== "converted" ? (
                          <Button
                            variant="ghost"
                            size="icon"
                            aria-label={`แปลง ${l.name} เป็นดีล`}
                            title="แปลงเป็นดีล"
                            disabled={pending}
                            onClick={() => convert(l)}
                          >
                            <ArrowRightLeft className="h-4 w-4 text-primary" />
                          </Button>
                        ) : null}
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label={`ลบ ${l.name}`}
                          title="ลบ"
                          disabled={pending}
                          onClick={() => remove(l)}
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

            <DataTableFrame table={table} className={listTableClass}>
              <DataTableHead
                table={table}
                sourceRows={leads}
                headClassName="uppercase tracking-wide"
              />
              <tbody>
                {table.rows.map((l) => {
                  const meta = statusMeta(l.status);
                  const converted = l.status === "converted";
                  return (
                    <tr
                      key={l.id}
                      className="group border-b border-border last:border-0 hover:bg-muted/30"
                    >
                      <td className="px-4 py-3">
                        <div className="break-words font-medium">{l.name}</div>
                        <div className="text-xs text-muted-foreground [overflow-wrap:anywhere]">
                          {[l.company_name, l.email].filter(Boolean).join(" · ") || "—"}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <Badge tone={meta.tone}>{meta.label}</Badge>
                      </td>
                      <td className="break-words px-4 py-3 text-muted-foreground">
                        {l.source || "—"}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-right font-medium tabular-nums">
                        {formatCurrency(l.value)}
                      </td>
                      <td className="px-4 py-2">
                        <div className="row-actions flex justify-end gap-1">
                          {!converted ? (
                            <Button
                              variant="ghost"
                              size="icon"
                              aria-label={`แปลง ${l.name} เป็นดีล`}
                              title="แปลงเป็นดีล"
                              disabled={pending}
                              onClick={() => convert(l)}
                            >
                              <ArrowRightLeft className="h-4 w-4 text-primary" />
                            </Button>
                          ) : null}
                          <Button
                            variant="ghost"
                            size="icon"
                            aria-label={`แก้ไข ${l.name}`}
                            title="แก้ไข"
                            onClick={() => openEdit(l)}
                          >
                            <Pencil className="h-4 w-4" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            aria-label={`ลบ ${l.name}`}
                            title="ลบ"
                            disabled={pending}
                            onClick={() => remove(l)}
                          >
                            <Trash2 className="h-4 w-4 text-destructive" />
                          </Button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
                <DataTableNoMatch table={table} />
              </tbody>
            </DataTableFrame>
          </>
        )}
      </div>

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={editing ? "แก้ไขลูกค้ามุ่งหวัง" : "เพิ่มลูกค้ามุ่งหวัง"}
        size="lg"
      >
        <form onSubmit={submit} className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <Label htmlFor="name">ชื่อ *</Label>
              <Input
                id="name"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                required
                autoFocus
              />
            </div>
            <div>
              <Label htmlFor="company_name">บริษัท</Label>
              <Input
                id="company_name"
                value={form.company_name}
                onChange={(e) => setForm({ ...form, company_name: e.target.value })}
              />
            </div>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <Label htmlFor="email">อีเมล</Label>
              <Input
                id="email"
                type="email"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
              />
            </div>
            <div>
              <Label htmlFor="phone">โทรศัพท์</Label>
              <Input
                id="phone"
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
              />
            </div>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <Label htmlFor="status">สถานะ</Label>
              <Select
                id="status"
                value={form.status}
                onChange={(e) =>
                  setForm({ ...form, status: e.target.value as LeadStatus })
                }
              >
                {STATUS.map((s) => (
                  <option key={s.value} value={s.value}>
                    {s.label}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <Label htmlFor="source">แหล่งที่มา</Label>
              <Input
                id="source"
                value={form.source}
                onChange={(e) => setForm({ ...form, source: e.target.value })}
                placeholder="เว็บไซต์, แนะนำต่อ…"
              />
            </div>
            <div>
              <Label htmlFor="value">มูลค่าโดยประมาณ</Label>
              <Input
                id="value"
                type="number"
                inputMode="numeric"
                min="0"
                value={form.value}
                onChange={(e) => setForm({ ...form, value: e.target.value })}
              />
            </div>
          </div>
          <div>
            <Label htmlFor="notes">หมายเหตุ</Label>
            <Textarea
              id="notes"
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
            />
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
              {pending ? "กำลังบันทึก…" : editing ? "บันทึกการแก้ไข" : "เพิ่มลูกค้ามุ่งหวัง"}
            </Button>
          </ModalFooter>
        </form>
      </Modal>
    </div>
  );
}
