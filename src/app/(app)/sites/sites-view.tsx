"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Building2, Cpu, MapPin, Pencil, Plus, Search, Trash2 } from "lucide-react";
import type { Site } from "@/lib/database.types";
import { splitSiteName } from "@/lib/site-name";
import { cn } from "@/lib/utils";
import { PageHeader } from "@/components/app/page-header";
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
import { saveSite, deleteSite } from "./actions";
import { SitesTabs } from "./sites-tabs";

type Option = { id: string; name: string };

/** Every machine kind / brand / model in use, shared by all the site rows. */
export type AssetVocab = { kinds: string[]; brands: string[]; models: string[] };
/** The three things a site can be narrowed by what it holds. */
type Facet = keyof AssetVocab;
const FACETS: { key: Facet; label: string }[] = [
  { key: "kinds", label: "ชนิดเครื่อง" },
  { key: "brands", label: "ยี่ห้อ" },
  { key: "models", label: "รุ่น" },
];

/**
 * `kinds` / `brands` / `models` hold indices into AssetVocab rather than the
 * names themselves — see the encoder in page.tsx for why.
 */
type SiteRow = Site & {
  equipmentCount: number;
  kinds: number[];
  brands: number[];
  models: number[];
};

const EMPTY = {
  gsd_id: "",
  name: "",
  company_id: "",
  address: "",
  map_url: "",
  contact_id: "",
  notes: "",
};

/** Chosen facet values, each an index into its vocabulary; "" is no filter. */
const NO_ASSET_FILTER: Record<Facet, string> = { kinds: "", brands: "", models: "" };

export function SitesView({
  sites,
  assetVocab,
  companies,
  contacts,
}: {
  sites: SiteRow[];
  assetVocab: AssetVocab;
  companies: Option[];
  contacts: Option[];
}) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [asset, setAsset] = useState(NO_ASSET_FILTER);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Site | null>(null);
  const [form, setForm] = useState(EMPTY);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const companyName = useMemo(() => {
    const m = new Map(companies.map((c) => [c.id, c.name]));
    return (id: string | null) => (id ? m.get(id) ?? "—" : "—");
  }, [companies]);

  /** How many sites hold each value, shown beside it in the filter list. */
  const siteCounts = useMemo(() => {
    const tally = (facet: Facet) => {
      const n = new Array<number>(assetVocab[facet].length).fill(0);
      for (const s of sites) for (const i of s[facet]) n[i]++;
      return n;
    };
    return { kinds: tally("kinds"), brands: tally("brands"), models: tally("models") };
  }, [sites, assetVocab]);

  const kindsAt = useMemo(
    () => (s: SiteRow) => s.kinds.map((i) => assetVocab.kinds[i]).join(", "),
    [assetVocab]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    // "" is no filter, and -1 is the one index no site can hold.
    const want = (f: Facet) => (asset[f] === "" ? -1 : Number(asset[f]));
    const kind = want("kinds");
    const brand = want("brands");
    const model = want("models");
    return sites.filter((s) => {
      if (
        q &&
        !s.name.toLowerCase().includes(q) &&
        !(s.address || "").toLowerCase().includes(q)
      )
        return false;
      if (kind >= 0 && !s.kinds.includes(kind)) return false;
      if (brand >= 0 && !s.brands.includes(brand)) return false;
      if (model >= 0 && !s.models.includes(model)) return false;
      return true;
    });
  }, [sites, query, asset]);

  const columns = useMemo<ColumnDef<SiteRow>[]>(
    () => [
      {
        key: "name",
        header: "ไซต์",
        sortAccessor: (s) => s.name,
        filter: { kind: "text", accessor: (s) => [s.name, s.address].filter(Boolean).join(" ") },
      },
      {
        key: "company",
        header: "นิติบุคคล",
        sortAccessor: (s) => companyName(s.company_id),
        filter: { kind: "select", accessor: (s) => companyName(s.company_id) },
      },
      {
        key: "equipmentCount",
        header: "อุปกรณ์",
        sortAccessor: (s) => s.equipmentCount,
      },
      { key: "_actions", header: "" },
    ],
    [companyName]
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
  function openEdit(s: Site) {
    setEditing(s);
    const { gsdId, name } = splitSiteName(s.name);
    setForm({
      gsd_id: gsdId,
      name,
      company_id: s.company_id || "",
      address: s.address || "",
      map_url: s.map_url || "",
      contact_id: s.contact_id || "",
      notes: s.notes || "",
    });
    setError(null);
    setOpen(true);
  }
  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    startTransition(async () => {
      const res = await saveSite({
        id: editing?.id,
        ...form,
        company_id: form.company_id || null,
        contact_id: form.contact_id || null,
      });
      if (!res.ok) return setError(res.error);
      setOpen(false);
      router.refresh();
    });
  }
  function remove(s: Site) {
    if (!confirm(`ลบไซต์ "${s.name}"? อุปกรณ์ในไซต์จะถูกลบด้วย`)) return;
    startTransition(async () => {
      const res = await deleteSite(s.id);
      if (!res.ok) alert(res.error);
      else router.refresh();
    });
  }

  return (
    <div>
      <PageHeader title="ไซต์งาน" subtitle="หน้างาน/สถานที่ติดตั้งของลูกค้า (1 นิติบุคคลมีได้หลายไซต์)">
        <Button onClick={openCreate}>
          <Plus className="h-4 w-4" /> เพิ่มไซต์
        </Button>
      </PageHeader>

      <SitesTabs current="list" />

      {/* What the list measures itself against: cards while it is narrow or
          under a thumb, the table otherwise. It ends before the dialog, which
          must stay free to cover the screen. */}
      <div className="@container">
        {/* On a phone: the search on one line, the sort picker and the filter
            button on the next, the three pickers sharing the last. From sm up
            everything is one wrapping row — where the search keeps a floor,
            or the pickers beside it would take the row and leave it a sliver. */}
        <div className="mb-4 grid grid-cols-3 gap-2 sm:flex sm:flex-wrap sm:items-center">
          <div className="col-span-3 flex flex-wrap items-center gap-2 sm:contents">
            <div className="relative w-full sm:min-w-[9rem] sm:max-w-xs sm:flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="ค้นหาชื่อไซต์, GSD ID…"
                aria-label="ค้นหาไซต์"
                enterKeyHint="search"
                className="pl-9"
              />
            </div>
            {sites.length ? <DataTableSortSelect table={table} /> : null}
            {/* After the three pickers once they are all one row. */}
            <DataTableFilterToggle table={table} className="sm:order-last" />
          </div>
          {FACETS.map(({ key, label }) =>
            assetVocab[key].length ? (
              <Combobox
                key={key}
                aria-label={label}
                className={cn(
                  "min-w-0 sm:w-44",
                  // The trigger only: the clear button beside it is a full
                  // 44px target under a thumb and would take the tint too.
                  asset[key] &&
                    "[&>button:first-child]:border-primary [&>button:first-child]:bg-accent"
                )}
                value={asset[key]}
                onChange={(v) => setAsset((a) => ({ ...a, [key]: v }))}
                placeholder={label}
                options={assetVocab[key].map((name, i) => ({
                  value: String(i),
                  label: name,
                  hint: `${siteCounts[key][i].toLocaleString("th-TH")} ไซต์`,
                }))}
              />
            ) : null
          )}
        </div>

        {sites.length === 0 ? (
          <EmptyState
            icon={MapPin}
            title="ยังไม่มีไซต์งาน"
            description="เพิ่มไซต์เพื่อจัดการอุปกรณ์และงานบริการตามสถานที่"
            action={
              <Button onClick={openCreate}>
                <Plus className="h-4 w-4" /> เพิ่มไซต์
              </Button>
            }
          />
        ) : (
          <>
            <DataTableCardFilters table={table} sourceRows={sites} />
            <div className={listCardsClass}>
              {table.rows.map((s) => (
                <ListCard
                  key={s.id}
                  href={`/sites/${s.id}`}
                  code={splitSiteName(s.name).gsdId || undefined}
                  title={splitSiteName(s.name).name}
                  meta={
                    <>
                      {s.address ? <span className="line-clamp-2">{s.address}</span> : null}
                      {s.company_id ? (
                        <span className="flex min-w-0 items-center gap-1">
                          <Building2 className="h-3.5 w-3.5 shrink-0" />
                          <span className="truncate">{companyName(s.company_id)}</span>
                        </span>
                      ) : null}
                      <span className="flex min-w-0 items-center gap-1">
                        <Cpu className="h-3.5 w-3.5 shrink-0" />
                        <span className="truncate">
                          อุปกรณ์ {s.equipmentCount.toLocaleString("th-TH")}
                          {s.kinds.length ? ` · ${kindsAt(s)}` : ""}
                        </span>
                      </span>
                    </>
                  }
                  actions={
                    <>
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={`แก้ไขไซต์ ${s.name}`}
                        title="แก้ไข"
                        onClick={() => openEdit(s)}
                      >
                        <Pencil className="h-4 w-4" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={`ลบไซต์ ${s.name}`}
                        title="ลบ"
                        onClick={() => remove(s)}
                      >
                        <Trash2 className="h-4 w-4 text-destructive" />
                      </Button>
                    </>
                  }
                />
              ))}
              <DataTableCardsFooter table={table} />
            </div>

            <DataTableFrame table={table} className={listTableClass}>
              <DataTableHead
                table={table}
                sourceRows={sites}
                headClassName="uppercase tracking-wide"
              />
              <tbody>
                {table.rows.map((s) => (
                  <tr
                    key={s.id}
                    className="group border-b border-border last:border-0 hover:bg-muted/30"
                  >
                    <td className="px-4 py-3">
                      {/* A wide tablet gets this table too. Under a thumb the
                          link takes the cell's padding as well — the padding
                          and the margin that undoes it leave the row as it
                          is — so the target is the row's height, not a line. */}
                      <Link
                        href={`/sites/${s.id}`}
                        className="group/name block min-w-[12rem] rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:-my-3 pointer-coarse:py-3"
                      >
                        {splitSiteName(s.name).gsdId ? (
                          <div className="font-mono text-xs text-muted-foreground">
                            {splitSiteName(s.name).gsdId}
                          </div>
                        ) : null}
                        <div className="break-words font-medium group-hover/name:text-primary">
                          {splitSiteName(s.name).name}
                        </div>
                        {s.address ? (
                          <div className="break-words text-xs text-muted-foreground">
                            {s.address}
                          </div>
                        ) : null}
                      </Link>
                    </td>
                    <td className="break-words px-4 py-3 text-muted-foreground">
                      {companyName(s.company_id)}
                    </td>
                    <td className="px-4 py-3 text-muted-foreground">
                      <span className="inline-flex items-center gap-1 whitespace-nowrap">
                        <Cpu className="h-3.5 w-3.5" /> {s.equipmentCount}
                      </span>
                      {/* Clamped, not truncated: a nowrap line would make the
                          whole list of kinds this column's minimum width. */}
                      {s.kinds.length ? (
                        <div className="line-clamp-1 max-w-[15rem] text-xs" title={kindsAt(s)}>
                          {kindsAt(s)}
                        </div>
                      ) : null}
                    </td>
                    <td className="px-4 py-3">
                      <div className="row-actions flex justify-end gap-1">
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label={`แก้ไขไซต์ ${s.name}`}
                          title="แก้ไข"
                          onClick={() => openEdit(s)}
                        >
                          <Pencil className="h-4 w-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label={`ลบไซต์ ${s.name}`}
                          title="ลบ"
                          onClick={() => remove(s)}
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
        title={editing ? "แก้ไขไซต์" : "เพิ่มไซต์"}
      >
        <form onSubmit={submit} className="space-y-4">
          <div>
            <Label htmlFor="gsd_id">GSD ID</Label>
            <Input
              id="gsd_id"
              inputMode="numeric"
              autoComplete="off"
              maxLength={8}
              pattern="[0-9]{8}"
              title="ตัวเลข 8 หลัก"
              value={form.gsd_id}
              onChange={(e) => setForm({ ...form, gsd_id: e.target.value.trim() })}
              placeholder="ตัวเลข 8 หลัก — เว้นว่างได้ถ้าไม่มี"
            />
          </div>
          <div>
            <Label htmlFor="name">ชื่อไซต์ *</Label>
            <Input
              id="name"
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              placeholder="เช่น โรงงานสาขา 1, อาคาร A"
              required
              autoFocus
            />
          </div>
          <div>
            <Label htmlFor="company_id">นิติบุคคล (ลูกค้า)</Label>
            <Combobox
              id="company_id"
              value={form.company_id}
              onChange={(company_id) => setForm({ ...form, company_id: company_id })}
              placeholder="— ไม่ระบุ —"
              options={companies.map((c) => ({ value: c.id, label: c.name }))}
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
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <Label htmlFor="map_url">ลิงก์แผนที่</Label>
              {/* The link keyboard without type="url": that type has the
                  browser refuse a link pasted without its scheme, and a site
                  already saved with one like that could not be saved again. */}
              <Input
                id="map_url"
                inputMode="url"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                value={form.map_url}
                onChange={(e) => setForm({ ...form, map_url: e.target.value })}
                placeholder="https://maps.google.com/…"
              />
            </div>
            <div>
              <Label htmlFor="contact_id">ผู้ติดต่อหน้างาน</Label>
              <Combobox
                id="contact_id"
                value={form.contact_id}
                onChange={(v) => setForm({ ...form, contact_id: v })}
                placeholder="— ไม่ระบุ —"
                options={contacts.map((c) => ({ value: c.id, label: c.name }))}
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
              {pending ? "กำลังบันทึก…" : editing ? "บันทึกการแก้ไข" : "เพิ่มไซต์"}
            </Button>
          </ModalFooter>
        </form>
      </Modal>
    </div>
  );
}
