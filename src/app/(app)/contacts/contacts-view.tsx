"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Mail, Pencil, Phone, Plus, Search, Trash2, Users } from "lucide-react";
import type { Contact } from "@/lib/database.types";
import { PageHeader } from "@/components/app/page-header";
import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Combobox } from "@/components/ui/combobox";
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
import { saveContact, deleteContact } from "./actions";

type CompanyOption = { id: string; name: string };

/** A link that looks like the ghost icon buttons it sits beside on a card. */
const ICON_LINK =
  "inline-flex h-(--control-h) w-(--control-h) shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground active:bg-border/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

const EMPTY = {
  first_name: "",
  last_name: "",
  email: "",
  phone: "",
  title: "",
  company_id: "",
  notes: "",
};

function fullName(c: Contact) {
  return [c.first_name, c.last_name].filter(Boolean).join(" ");
}

export function ContactsView({
  contacts,
  companies,
}: {
  contacts: Contact[];
  companies: CompanyOption[];
}) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Contact | null>(null);
  const [form, setForm] = useState(EMPTY);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const companyName = useMemo(() => {
    const m = new Map(companies.map((c) => [c.id, c.name]));
    return (id: string | null) => (id ? m.get(id) ?? "—" : "—");
  }, [companies]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return contacts;
    // Company and phone too: a card prints both, and a search that cannot
    // find what is on screen reads as broken.
    return contacts.filter(
      (c) =>
        fullName(c).toLowerCase().includes(q) ||
        (c.email || "").toLowerCase().includes(q) ||
        (c.title || "").toLowerCase().includes(q) ||
        (c.phone || "").toLowerCase().includes(q) ||
        (c.company_id ? companyName(c.company_id).toLowerCase().includes(q) : false)
    );
  }, [contacts, query, companyName]);

  const columns = useMemo<ColumnDef<Contact>[]>(
    () => [
      {
        key: "name",
        header: "ชื่อ",
        sortAccessor: (c) => fullName(c),
        filter: { kind: "text", accessor: (c) => fullName(c) },
      },
      {
        key: "company",
        header: "บริษัท",
        sortAccessor: (c) => companyName(c.company_id),
        filter: {
          kind: "select",
          accessor: (c) => companyName(c.company_id),
          options: companies.map((co) => ({ value: co.name, label: co.name })),
        },
      },
      {
        key: "email",
        header: "อีเมล",
        sortAccessor: (c) => c.email,
        filter: { kind: "text", accessor: (c) => c.email },
      },
      {
        key: "phone",
        header: "โทรศัพท์",
        sortAccessor: (c) => c.phone,
        filter: { kind: "text", accessor: (c) => c.phone },
      },
      { key: "_actions", header: "" },
    ],
    [companies, companyName]
  );
  const table = useDataTable(filtered, columns, {
    initialSort: { key: "name", dir: "asc" },
  });

  function openCreate() {
    setEditing(null);
    setForm(EMPTY);
    setError(null);
    setOpen(true);
  }

  function openEdit(c: Contact) {
    setEditing(c);
    setForm({
      first_name: c.first_name,
      last_name: c.last_name || "",
      email: c.email || "",
      phone: c.phone || "",
      title: c.title || "",
      company_id: c.company_id || "",
      notes: c.notes || "",
    });
    setError(null);
    setOpen(true);
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    startTransition(async () => {
      const res = await saveContact({
        id: editing?.id,
        ...form,
        company_id: form.company_id || null,
      });
      if (!res.ok) return setError(res.error);
      setOpen(false);
      router.refresh();
    });
  }

  function remove(c: Contact) {
    if (!confirm(`ลบ "${fullName(c)}"?`)) return;
    startTransition(async () => {
      const res = await deleteContact(c.id);
      if (!res.ok) alert(res.error);
      else router.refresh();
    });
  }

  return (
    <div>
      <PageHeader title="ผู้ติดต่อ" subtitle="บุคคลที่คุณติดต่อและทำงานด้วย">
        <Button onClick={openCreate}>
          <Plus className="h-4 w-4" /> เพิ่มผู้ติดต่อ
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
              placeholder="ค้นหาผู้ติดต่อ…"
              aria-label="ค้นหาผู้ติดต่อ"
              enterKeyHint="search"
              className="pl-9"
            />
          </div>
          <DataTableSortSelect table={table} />
          <DataTableFilterToggle table={table} />
        </div>

        {contacts.length === 0 ? (
          <EmptyState
            icon={Users}
            title="ยังไม่มีผู้ติดต่อ"
            description="เพิ่มบุคคลที่คุณกำลังทำงานด้วย"
            action={
              <Button onClick={openCreate}>
                <Plus className="h-4 w-4" /> เพิ่มผู้ติดต่อ
              </Button>
            }
          />
        ) : (
          <>
            <DataTableCardFilters table={table} sourceRows={contacts} />
            {/* A contact has no page of its own: the card opens the form. */}
            <div className={listCardsClass}>
              {table.rows.map((c) => {
                const about = [c.title, c.company_id ? companyName(c.company_id) : null]
                  .filter(Boolean)
                  .join(" · ");
                return (
                  <ListCard
                    key={c.id}
                    onClick={() => openEdit(c)}
                    leading={<Avatar name={fullName(c)} />}
                    title={fullName(c)}
                    meta={
                      about || c.email || c.phone ? (
                        <>
                          {about ? <span>{about}</span> : null}
                          {c.email ? (
                            <span className="flex min-w-0 items-center gap-1">
                              <Mail className="h-3 w-3 shrink-0" />
                              <span className="min-w-0 truncate">{c.email}</span>
                            </span>
                          ) : null}
                          {c.phone ? (
                            <span className="flex items-center gap-1">
                              <Phone className="h-3 w-3 shrink-0" />
                              {c.phone}
                            </span>
                          ) : null}
                        </>
                      ) : undefined
                    }
                    actions={
                      <>
                        {c.email ? (
                          <a
                            href={`mailto:${c.email}`}
                            aria-label={`ส่งอีเมลถึง ${fullName(c)}`}
                            title="ส่งอีเมล"
                            className={ICON_LINK}
                          >
                            <Mail className="h-4 w-4" />
                          </a>
                        ) : null}
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => remove(c)}
                          aria-label={`ลบ ${fullName(c)}`}
                          title="ลบ"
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
                sourceRows={contacts}
                headClassName="uppercase tracking-wide"
              />
              <tbody>
                {table.rows.map((c) => (
                  <tr
                    key={c.id}
                    className="group border-b border-border last:border-0 hover:bg-muted/30"
                  >
                    <td className="px-4 py-3">
                      <div className="flex min-w-0 items-center gap-3">
                        <Avatar name={fullName(c)} />
                        <div className="min-w-0">
                          <div className="break-words font-medium">{fullName(c)}</div>
                          {c.title ? (
                            <div className="break-words text-xs text-muted-foreground">
                              {c.title}
                            </div>
                          ) : null}
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3 text-muted-foreground">
                      {companyName(c.company_id)}
                    </td>
                    <td className="px-4 py-3">
                      {c.email ? (
                        // The negative margin and matching padding make the
                        // link as tall as the row under a thumb without
                        // making the row any taller.
                        <a
                          href={`mailto:${c.email}`}
                          className="inline-flex items-center gap-1 rounded-sm text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:-my-3 pointer-coarse:py-3"
                        >
                          <Mail className="h-3.5 w-3.5 shrink-0" />
                          <span className="[overflow-wrap:anywhere]">{c.email}</span>
                        </a>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-muted-foreground">
                      {c.phone ? (
                        <span className="inline-flex items-center gap-1">
                          <Phone className="h-3.5 w-3.5" />
                          {c.phone}
                        </span>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td className="px-4 py-2">
                      <div className="row-actions flex justify-end gap-1">
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => openEdit(c)}
                          aria-label={`แก้ไข ${fullName(c)}`}
                          title="แก้ไข"
                        >
                          <Pencil className="h-4 w-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => remove(c)}
                          aria-label={`ลบ ${fullName(c)}`}
                          title="ลบ"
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
        title={editing ? "แก้ไขผู้ติดต่อ" : "เพิ่มผู้ติดต่อ"}
        size="lg"
      >
        <form onSubmit={submit} className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <Label htmlFor="first_name">ชื่อ *</Label>
              <Input
                id="first_name"
                value={form.first_name}
                onChange={(e) => setForm({ ...form, first_name: e.target.value })}
                required
                autoFocus
              />
            </div>
            <div>
              <Label htmlFor="last_name">นามสกุล</Label>
              <Input
                id="last_name"
                value={form.last_name}
                onChange={(e) => setForm({ ...form, last_name: e.target.value })}
              />
            </div>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <Label htmlFor="title">ตำแหน่ง</Label>
              <Input
                id="title"
                value={form.title}
                onChange={(e) => setForm({ ...form, title: e.target.value })}
              />
            </div>
            <div>
              <Label htmlFor="company_id">บริษัท</Label>
              <Combobox
                id="company_id"
                value={form.company_id}
                onChange={(company_id) => setForm({ ...form, company_id: company_id })}
                placeholder="— ไม่มี —"
                options={companies.map((c) => ({ value: c.id, label: c.name }))}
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
              {pending ? "กำลังบันทึก…" : editing ? "บันทึกการแก้ไข" : "เพิ่มผู้ติดต่อ"}
            </Button>
          </ModalFooter>
        </form>
      </Modal>
    </div>
  );
}
