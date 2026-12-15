"use client";

import { useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Building2, Globe, Pencil, Phone, Plus, Search, Tag, Trash2, X } from "lucide-react";
import type { Company } from "@/lib/database.types";
import { PageHeader } from "@/components/app/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Chip, ChipRow } from "@/components/ui/chip";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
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
import { saveCompany, deleteCompany } from "./actions";

/** Suggested customer tags (users can also type their own). */
const COMMON_TAGS = ["Shell", "PTT", "BCP", "บ้าน", "โรงงาน", "โรงแรม"];

/** A link that looks like the ghost icon buttons it sits beside on a card. */
const ICON_LINK =
  "inline-flex h-(--control-h) w-(--control-h) shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground active:bg-border/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

const websiteHref = (w: string) => (w.startsWith("http") ? w : `https://${w}`);
const websiteLabel = (w: string) => w.replace(/^https?:\/\//, "");

const EMPTY = {
  customer_code: "",
  tax_id: "",
  name: "",
  industry: "",
  website: "",
  phone: "",
  address: "",
  notes: "",
  tags: [] as string[],
};

export function CompaniesView({ companies }: { companies: Company[] }) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [tagFilter, setTagFilter] = useState<string[]>([]);
  const [tagInput, setTagInput] = useState("");
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Company | null>(null);
  const [form, setForm] = useState(EMPTY);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const formRef = useRef<HTMLFormElement>(null);

  // All tags in use (+ the common suggestions), for the filter bar.
  const allTags = useMemo(() => {
    const set = new Set<string>(COMMON_TAGS);
    companies.forEach((c) => (c.tags || []).forEach((t) => set.add(t)));
    return [...set];
  }, [companies]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return companies.filter((c) => {
      if (
        tagFilter.length &&
        !tagFilter.some((t) => (c.tags || []).includes(t)) // match ANY selected tag
      )
        return false;
      if (!q) return true;
      // Phone and website too: a card prints both, and a search that cannot
      // find what is on screen reads as broken.
      return (
        c.name.toLowerCase().includes(q) ||
        (c.customer_code || "").toLowerCase().includes(q) ||
        (c.tax_id || "").toLowerCase().includes(q) ||
        (c.industry || "").toLowerCase().includes(q) ||
        (c.phone || "").toLowerCase().includes(q) ||
        (c.website || "").toLowerCase().includes(q) ||
        (c.tags || []).some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [companies, query, tagFilter]);

  const columns = useMemo<ColumnDef<Company>[]>(
    () => [
      {
        key: "customer_code",
        header: "รหัส",
        sortAccessor: (c) => c.customer_code,
        filter: { kind: "text", accessor: (c) => c.customer_code },
      },
      {
        key: "name",
        header: "ชื่อ",
        sortAccessor: (c) => c.name,
        filter: { kind: "text", accessor: (c) => c.name },
      },
      { key: "tags", header: "แท็ก" }, // filtered via the tag chips above
      {
        key: "tax_id",
        header: "Tax ID",
        sortAccessor: (c) => c.tax_id,
        filter: { kind: "text", accessor: (c) => c.tax_id },
      },
      {
        key: "website",
        header: "เว็บไซต์",
        sortAccessor: (c) => c.website,
        filter: { kind: "text", accessor: (c) => c.website },
      },
      {
        key: "phone",
        header: "โทรศัพท์",
        sortAccessor: (c) => c.phone,
        filter: { kind: "text", accessor: (c) => c.phone },
      },
      { key: "_actions", header: "" },
    ],
    []
  );
  const table = useDataTable(filtered, columns, {
    initialSort: { key: "name", dir: "asc" },
  });

  const toggleFilterTag = (t: string) =>
    setTagFilter((f) => (f.includes(t) ? f.filter((x) => x !== t) : [...f, t]));

  // A tapped tag is an edit like a typed one, but setting state fires no DOM
  // event, and the dialog counts edits by the change events that reach it.
  // One is sent by hand, so a stray tap outside asks before closing.
  const markEdited = () =>
    formRef.current?.dispatchEvent(new Event("change", { bubbles: true }));

  function toggleFormTag(t: string) {
    setForm((f) => ({
      ...f,
      tags: f.tags.includes(t) ? f.tags.filter((x) => x !== t) : [...f.tags, t],
    }));
    markEdited();
  }
  function addFormTag() {
    const t = tagInput.trim();
    if (!t) return;
    setForm((f) => ({ ...f, tags: f.tags.includes(t) ? f.tags : [...f.tags, t] }));
    setTagInput("");
    markEdited();
  }

  function openCreate() {
    setEditing(null);
    setForm(EMPTY);
    setError(null);
    setOpen(true);
  }

  function openEdit(c: Company) {
    setEditing(c);
    setForm({
      customer_code: c.customer_code || "",
      tax_id: c.tax_id || "",
      name: c.name,
      industry: c.industry || "",
      website: c.website || "",
      phone: c.phone || "",
      address: c.address || "",
      notes: c.notes || "",
      tags: c.tags || [],
    });
    setError(null);
    setOpen(true);
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    startTransition(async () => {
      const res = await saveCompany({ id: editing?.id, ...form });
      if (!res.ok) return setError(res.error);
      setOpen(false);
      router.refresh();
    });
  }

  function remove(c: Company) {
    if (!confirm(`ลบ "${c.name}"? การลบนี้ย้อนกลับไม่ได้`)) return;
    startTransition(async () => {
      const res = await deleteCompany(c.id);
      if (!res.ok) alert(res.error);
      else router.refresh();
    });
  }

  return (
    <div>
      <PageHeader title="ลูกค้า" subtitle="องค์กร/ลูกค้าที่คุณทำธุรกิจด้วย">
        <Button onClick={openCreate}>
          <Plus className="h-4 w-4" /> เพิ่มลูกค้า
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
              placeholder="ค้นหาลูกค้า / รหัส / Tax ID / แท็ก…"
              aria-label="ค้นหาลูกค้า"
              enterKeyHint="search"
              className="pl-9"
            />
          </div>
          <DataTableSortSelect table={table} />
          <DataTableFilterToggle table={table} />
        </div>

        {allTags.length ? (
          // The label and ล้าง stay put while the tags scroll sideways, so a
          // filter that is on is never scrolled out of sight. Both are as tall
          // as a chip, to sit level with the tags and not with the scrollbar
          // a mouse gets underneath them.
          <div className="mb-3 flex items-start gap-1.5">
            <span className="inline-flex h-8 shrink-0 items-center gap-1 whitespace-nowrap text-xs text-muted-foreground pointer-coarse:h-10">
              <Tag className="h-3.5 w-3.5" />
              <span className="max-sm:sr-only">
                กรองแท็ก{tagFilter.length ? ` (${tagFilter.length})` : ""}:
              </span>
              {tagFilter.length ? (
                <span className="tabular-nums sm:hidden" aria-hidden>
                  {tagFilter.length}
                </span>
              ) : null}
            </span>
            {tagFilter.length ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setTagFilter([])}
                className="shrink-0 px-2 text-xs"
              >
                ล้าง
              </Button>
            ) : null}
            <ChipRow oneLine className="flex-1" aria-label="กรองแท็ก">
              {allTags.map((t) => (
                <Chip
                  key={t}
                  active={tagFilter.includes(t)}
                  onClick={() => toggleFilterTag(t)}
                  className="max-w-full"
                >
                  <span className="min-w-0 truncate">{t}</span>
                </Chip>
              ))}
            </ChipRow>
          </div>
        ) : null}

        {companies.length === 0 ? (
          <EmptyState
            icon={Building2}
            title="ยังไม่มีบริษัท"
            description="เพิ่มบริษัทแรกของคุณเพื่อเริ่มเชื่อมโยงผู้ติดต่อและดีล"
            action={
              <Button onClick={openCreate}>
                <Plus className="h-4 w-4" /> เพิ่มลูกค้า
              </Button>
            }
          />
        ) : (
          <>
            <DataTableCardFilters table={table} sourceRows={companies} />
            {/* A customer has no page of its own: the card opens the form. */}
            <div className={listCardsClass}>
              {table.rows.map((c) => (
                <ListCard
                  key={c.id}
                  onClick={() => openEdit(c)}
                  code={c.customer_code || undefined}
                  title={c.name}
                  badges={
                    c.tags?.length
                      ? c.tags.map((t) => (
                          <Badge key={t} tone="muted">
                            {t}
                          </Badge>
                        ))
                      : undefined
                  }
                  meta={
                    c.tax_id || c.phone || c.website ? (
                      <>
                        {c.tax_id ? (
                          <span>
                            Tax ID <span className="font-mono">{c.tax_id}</span>
                          </span>
                        ) : null}
                        {c.phone ? (
                          <span className="flex items-center gap-1">
                            <Phone className="h-3 w-3 shrink-0" />
                            {c.phone}
                          </span>
                        ) : null}
                        {c.website ? (
                          <span className="flex min-w-0 items-center gap-1">
                            <Globe className="h-3 w-3 shrink-0" />
                            <span className="min-w-0 truncate">{websiteLabel(c.website)}</span>
                          </span>
                        ) : null}
                      </>
                    ) : undefined
                  }
                  actions={
                    <>
                      {c.website ? (
                        <a
                          href={websiteHref(c.website)}
                          target="_blank"
                          rel="noreferrer"
                          aria-label={`เปิดเว็บไซต์ ${c.name}`}
                          title="เปิดเว็บไซต์"
                          className={ICON_LINK}
                        >
                          <Globe className="h-4 w-4" />
                        </a>
                      ) : null}
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => remove(c)}
                        aria-label={`ลบ ${c.name}`}
                        title="ลบ"
                      >
                        <Trash2 className="h-4 w-4 text-destructive" />
                      </Button>
                    </>
                  }
                />
              ))}
              <DataTableCardsFooter table={table} />
            </div>

            <DataTableFrame
              table={table}
              className={listTableClass}
              tableClassName="min-w-[48rem]"
            >
              <DataTableHead
                table={table}
                sourceRows={companies}
                headClassName="uppercase tracking-wide"
              />
              <tbody>
                {table.rows.map((c) => (
                  <tr
                    key={c.id}
                    className="group border-b border-border last:border-0 hover:bg-muted/30"
                  >
                    <td className="whitespace-nowrap px-4 py-3 font-mono text-xs text-muted-foreground">
                      {c.customer_code || "—"}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex min-w-0 items-center gap-3">
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-accent text-accent-foreground">
                          <Building2 className="h-4.5 w-4.5" />
                        </span>
                        <span className="min-w-0 break-words font-medium">{c.name}</span>
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      {c.tags && c.tags.length ? (
                        <div className="flex flex-wrap gap-1">
                          {c.tags.map((t) => (
                            // A tag is typed by hand and may run long.
                            <Badge key={t} tone="muted" className="whitespace-normal break-words">
                              {t}
                            </Badge>
                          ))}
                        </div>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 font-mono text-xs text-muted-foreground">
                      {c.tax_id || "—"}
                    </td>
                    <td className="px-4 py-3">
                      {c.website ? (
                        // The negative margin and matching padding make the
                        // link as tall as the row under a thumb without
                        // making the row any taller.
                        <a
                          href={websiteHref(c.website)}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 rounded-sm text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:-my-3 pointer-coarse:py-3"
                        >
                          <Globe className="h-3.5 w-3.5 shrink-0" />
                          <span className="[overflow-wrap:anywhere]">{websiteLabel(c.website)}</span>
                        </a>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-muted-foreground">
                      {c.phone || "—"}
                    </td>
                    <td className="px-4 py-2">
                      <div className="row-actions flex justify-end gap-1">
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => openEdit(c)}
                          aria-label={`แก้ไข ${c.name}`}
                          title="แก้ไข"
                        >
                          <Pencil className="h-4 w-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => remove(c)}
                          aria-label={`ลบ ${c.name}`}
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
        title={editing ? "แก้ไขบริษัท" : "เพิ่มบริษัท"}
        size="lg"
      >
        <form ref={formRef} onSubmit={submit} className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-[160px_1fr]">
            <div>
              <Label htmlFor="customer_code">รหัสลูกค้า</Label>
              <Input
                id="customer_code"
                value={form.customer_code}
                onChange={(e) => setForm({ ...form, customer_code: e.target.value })}
                placeholder="L000001"
                autoCorrect="off"
                spellCheck={false}
              />
            </div>
            <div>
              <Label htmlFor="name">ชื่อบริษัท *</Label>
              <Input
                id="name"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                required
                autoFocus
              />
            </div>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <Label htmlFor="tax_id">Tax ID (เลขผู้เสียภาษี)</Label>
              <Input
                id="tax_id"
                value={form.tax_id}
                onChange={(e) => setForm({ ...form, tax_id: e.target.value })}
                placeholder="0105xxxxxxxxx"
                inputMode="numeric"
              />
            </div>
            <div>
              <Label htmlFor="industry">อุตสาหกรรม</Label>
              <Input
                id="industry"
                value={form.industry}
                onChange={(e) => setForm({ ...form, industry: e.target.value })}
              />
            </div>
            <div>
              <Label htmlFor="phone">โทรศัพท์</Label>
              <Input
                id="phone"
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
              />
            </div>
          </div>

          <div>
            <Label id="tags_label">แท็ก (ติดได้หลายอัน · ใช้กรอง)</Label>
            {/* Wrapped, not one swiping line: every tag that is on has to be
                in sight while the form is being filled in. */}
            <div
              role="group"
              aria-labelledby="tags_label"
              className="flex flex-wrap gap-1.5 pointer-coarse:gap-2"
            >
              {[...new Set([...COMMON_TAGS, ...form.tags])].map((t) => (
                <Chip
                  key={t}
                  active={form.tags.includes(t)}
                  onClick={() => toggleFormTag(t)}
                  className="max-w-full"
                >
                  {form.tags.includes(t) ? <X className="h-3 w-3 shrink-0" /> : null}
                  <span className="min-w-0 truncate">{t}</span>
                </Chip>
              ))}
            </div>
            <div className="mt-2 flex gap-2">
              <Input
                value={tagInput}
                onChange={(e) => setTagInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    addFormTag();
                  }
                }}
                placeholder="เพิ่มแท็กใหม่ แล้วกด Enter"
                aria-label="แท็กใหม่"
                enterKeyHint="done"
              />
              <Button
                type="button"
                variant="secondary"
                onClick={addFormTag}
                className="shrink-0"
              >
                เพิ่ม
              </Button>
            </div>
          </div>
          <div>
            <Label htmlFor="website">เว็บไซต์</Label>
            {/* Not type="url": "company.com" is how it is written here, and the
                browser would refuse to save an address without a scheme. */}
            <Input
              id="website"
              value={form.website}
              onChange={(e) => setForm({ ...form, website: e.target.value })}
              placeholder="company.com"
              inputMode="url"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
            />
          </div>
          <div>
            <Label htmlFor="address">ที่อยู่</Label>
            <Input
              id="address"
              value={form.address}
              onChange={(e) => setForm({ ...form, address: e.target.value })}
            />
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
              {pending ? "กำลังบันทึก…" : editing ? "บันทึกการแก้ไข" : "เพิ่มบริษัท"}
            </Button>
          </ModalFooter>
        </form>
      </Modal>
    </div>
  );
}
