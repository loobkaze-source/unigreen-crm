"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  Box,
  Building2,
  FolderKanban,
  Layers,
  MapPin,
  Pencil,
  Plus,
  Repeat,
  ShieldCheck,
  Trash2,
  User,
} from "lucide-react";
import type {
  AssetType,
  Equipment,
  EquipmentCategory,
  Site,
} from "@/lib/database.types";
import { splitSiteName } from "@/lib/site-name";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Combobox } from "@/components/ui/combobox";
import { Textarea } from "@/components/ui/textarea";
import { Modal, ModalFooter } from "@/components/ui/modal";
import {
  useDataTable,
  DataTableFrame,
  DataTableHead,
  DataTableNoMatch,
  DataTableFilterToggle,
  type ColumnDef,
} from "@/components/ui/data-table";
import { warrantyEnd, warrantyState } from "@/lib/warranty";
import { assetCode } from "@/lib/asset";
import { fmtDate } from "@/lib/format";
import { cn, formatCurrency } from "@/lib/utils";
import {
  saveEquipment,
  deleteEquipment,
  saveAssetGroup,
  deleteAssetGroup,
  assignAssetsToGroup,
} from "../actions";

const CATEGORIES: { value: EquipmentCategory; label: string }[] = [
  { value: "solar_panel", label: "แผงโซลาร์" },
  { value: "inverter", label: "อินเวอร์เตอร์" },
  { value: "ev_charger", label: "เครื่องชาร์จ EV" },
  { value: "ATG", label: "ATG" },
  { value: "VRU", label: "VRU" },
  { value: "Double-Wall Pipe", label: "Double-Wall Pipe" },
  { value: "battery", label: "แบตเตอรี่" },
  { value: "meter", label: "มิเตอร์" },
  { value: "other", label: "อื่นๆ" },
];
const catLabel = (v: EquipmentCategory) =>
  CATEGORIES.find((c) => c.value === v)?.label ?? v;

/** The rename / delete button inside a group's pill: 28px for a mouse, 40px under a thumb. */
const groupButton =
  "inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted active:bg-border/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:h-10 pointer-coarse:w-10";
/**
 * "จัดการ" in a side card's header. The word stays small; the negative margin
 * lets its target be a full control's height without the header growing.
 */
const manageLink =
  "-my-2 -mr-2 inline-flex h-9 shrink-0 items-center rounded-md px-2 text-xs font-medium text-primary transition-colors hover:bg-muted active:bg-muted/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:-my-3 pointer-coarse:h-11 pointer-coarse:px-3";
/** The box round a row's checkbox, which is what a thumb actually lands on. */
const checkTarget =
  "flex h-8 w-8 cursor-pointer items-center justify-center pointer-coarse:h-11 pointer-coarse:w-11";

/** The identifier shown as "Asset ID": serial (object) or project no. (project). */
const assetId = (eq: Equipment) =>
  (eq.asset_type === "project" ? eq.project_number : eq.serial_number) || "—";

type Brief = { id: string; title: string; status: string; end_date: string | null };
type WarrantyBrief = Brief & { kind: string };
type Group = { id: string; name: string; site_id: string };

export function SiteDetail({
  changeLog,
  site,
  equipment,
  groups,
  warranties,
  contracts,
  priceByAsset,
  companyName,
  contactName,
}: {
  /** The record's own history, rendered on the server and handed in. */
  changeLog?: React.ReactNode;
  site: Site;
  equipment: Equipment[];
  groups: Group[];
  warranties: WarrantyBrief[];
  contracts: Brief[];
  priceByAsset: Record<string, number>;
  companyName?: string;
  contactName?: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Equipment | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  // Per-column sort + filter for the asset table.
  const columns = useMemo<ColumnDef<Equipment>[]>(
    () => [
      {
        key: "code",
        header: "รหัส Asset",
        sortAccessor: (eq) => eq.code ?? null,
        filter: { kind: "text", accessor: (eq) => assetCode(eq.code) },
      },
      {
        key: "name",
        header: "Asset",
        sortAccessor: (eq) => eq.name,
        filter: { kind: "text", accessor: (eq) => eq.name },
      },
      {
        key: "type",
        header: "ชนิดเครื่อง",
        // This column and the delivery date are the two a narrow card can
        // spare. They show from a 56rem card — measured on the card, not the
        // window, which may be sharing its width with the sidebar — and until
        // then are read under the asset's name. The row's cells carry the
        // same class, or every later column would shift.
        className: "hidden @4xl:table-cell",
        sortAccessor: (eq) =>
          eq.asset_type === "project" ? "โครงการ" : catLabel(eq.category),
        filter: {
          kind: "select",
          accessor: (eq) =>
            eq.asset_type === "project" ? "โครงการ" : catLabel(eq.category),
        },
      },
      {
        key: "group",
        header: "กลุ่ม",
        sortAccessor: (eq) => groups.find((g) => g.id === eq.group_id)?.name ?? null,
        filter: {
          kind: "select",
          accessor: (eq) => groups.find((g) => g.id === eq.group_id)?.name ?? null,
        },
      },
      {
        key: "assetId",
        header: "Serial / เลขโครงการ",
        sortAccessor: (eq) => assetId(eq),
        filter: { kind: "text", accessor: (eq) => assetId(eq) },
      },
      {
        key: "install_date",
        header: "วันส่งมอบวันแรก",
        className: "hidden @4xl:table-cell",
        sortAccessor: (eq) => eq.install_date,
        filter: { kind: "text", accessor: (eq) => eq.install_date },
      },
      {
        key: "warranty",
        header: "ประกัน",
        sortAccessor: (eq) =>
          warrantyEnd(eq.warranty_start, eq.warranty_months)?.getTime() ?? null,
        filter: {
          kind: "select",
          accessor: (eq) =>
            warrantyState(warrantyEnd(eq.warranty_start, eq.warranty_months)),
          options: [
            { value: "active", label: "ในประกัน" },
            { value: "expired", label: "หมดประกัน" },
            { value: "none", label: "ไม่มี" },
          ],
        },
      },
      { key: "_actions", header: "" },
    ],
    [groups]
  );
  /**
   * The six kinds the app has a Thai label for, plus whatever this site's
   * assets are actually filed as — the vocabulary lives in the data now, so the
   * picker has to read it from there rather than from a fixed list.
   */
  const categoryOptions = useMemo(() => {
    const seen = new Map(CATEGORIES.map((c) => [c.value, c.label]));
    for (const eq of equipment) {
      if (eq.category && !seen.has(eq.category)) seen.set(eq.category, eq.category);
    }
    return [...seen].map(([value, label]) => ({ value, label }));
  }, [equipment]);

  const assetTable = useDataTable(equipment, columns, {
    initialSort: { key: "code", dir: "asc" },
  });
  const visibleAssets = assetTable.rows;

  // Bulk group assignment via checkboxes (operates on the visible rows).
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bulkGroup, setBulkGroup] = useState("");
  const allSelected =
    visibleAssets.length > 0 && visibleAssets.every((e) => selected.has(e.id));
  function toggleOne(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }
  function toggleAll() {
    setSelected((prev) => {
      const next = new Set(prev);
      if (visibleAssets.every((e) => prev.has(e.id))) {
        visibleAssets.forEach((e) => next.delete(e.id));
      } else {
        visibleAssets.forEach((e) => next.add(e.id));
      }
      return next;
    });
  }
  function assignSelected(groupId: string | null) {
    if (selected.size === 0) return;
    startTransition(async () => {
      const res = await assignAssetsToGroup([...selected], groupId, site.id);
      if (!res.ok) return alert(res.error);
      setSelected(new Set());
      setBulkGroup("");
      router.refresh();
    });
  }

  const EMPTY = {
    name: "",
    asset_tag: "",
    asset_type: "object" as AssetType,
    category: "solar_panel" as EquipmentCategory,
    brand: "",
    model: "",
    serial_number: "",
    project_number: "",
    group_id: "",
    warranty_months: "",
    warranty_start: "",
    install_date: "",
    notes: "",
  };
  const [form, setForm] = useState(EMPTY);

  function openCreate() {
    setEditing(null);
    setForm(EMPTY);
    setError(null);
    setOpen(true);
  }
  function openEdit(eq: Equipment) {
    setEditing(eq);
    setForm({
      name: eq.name,
      asset_tag: eq.asset_tag || "",
      asset_type: eq.asset_type || "object",
      category: eq.category,
      brand: eq.brand || "",
      model: eq.model || "",
      serial_number: eq.serial_number || "",
      project_number: eq.project_number || "",
      group_id: eq.group_id || "",
      warranty_months: eq.warranty_months != null ? String(eq.warranty_months) : "",
      warranty_start: eq.warranty_start || "",
      install_date: eq.install_date || "",
      notes: eq.notes || "",
    });
    setError(null);
    setOpen(true);
  }
  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    startTransition(async () => {
      const res = await saveEquipment({
        id: editing?.id,
        site_id: site.id,
        name: form.name,
        asset_tag: form.asset_tag,
        asset_type: form.asset_type,
        category: form.category,
        brand: form.brand,
        model: form.model,
        serial_number: form.serial_number,
        project_number: form.project_number,
        group_id: form.group_id || null,
        warranty_months: form.warranty_months ? Number(form.warranty_months) : null,
        warranty_start: form.warranty_start || null,
        install_date: form.install_date || null,
        notes: form.notes,
      });
      if (!res.ok) return setError(res.error);
      setOpen(false);
      router.refresh();
    });
  }
  function remove(eq: Equipment) {
    if (!confirm(`ลบ Asset "${eq.name}"?`)) return;
    startTransition(async () => {
      const res = await deleteEquipment(eq.id, site.id);
      if (!res.ok) alert(res.error);
      else router.refresh();
    });
  }

  const groupName = (id: string | null) =>
    id ? groups.find((g) => g.id === id)?.name : undefined;
  const groupCount = (id: string) =>
    equipment.filter((eq) => eq.group_id === id).length;

  function addGroup() {
    const name = window.prompt("ตั้งชื่อกลุ่ม Asset ใหม่");
    if (!name?.trim()) return;
    startTransition(async () => {
      const res = await saveAssetGroup({ site_id: site.id, name });
      if (!res.ok) alert(res.error);
      else router.refresh();
    });
  }
  function renameGroup(g: Group) {
    const name = window.prompt("เปลี่ยนชื่อกลุ่ม", g.name);
    if (!name?.trim() || name === g.name) return;
    startTransition(async () => {
      const res = await saveAssetGroup({ id: g.id, site_id: site.id, name });
      if (!res.ok) alert(res.error);
      else router.refresh();
    });
  }
  function removeGroup(g: Group) {
    if (!confirm(`ลบกลุ่ม "${g.name}"? (Asset ในกลุ่มจะไม่ถูกลบ แค่หลุดจากกลุ่ม)`)) return;
    startTransition(async () => {
      const res = await deleteAssetGroup(g.id, site.id);
      if (!res.ok) alert(res.error);
      else router.refresh();
    });
  }

  const isProject = form.asset_type === "project";

  const stationName = splitSiteName(site.name);
  const mapHref =
    site.map_url ||
    (site.address
      ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(site.address)}`
      : null);

  return (
    <div>
      {/* A bordered button, not a line of muted text: on a phone or a tablet
          this is the only way back to the list. */}
      <Link
        href="/sites"
        className="mb-4 inline-flex min-h-(--control-h) items-center gap-2 rounded-lg border border-border bg-card px-4 py-2.5 text-sm font-semibold shadow-sm transition-colors hover:border-primary hover:text-primary active:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <ArrowLeft className="h-4.5 w-4.5" /> กลับไปไซต์งาน
      </Link>

      <div className="mb-5">
        {stationName.gsdId ? (
          <div className="font-mono text-sm text-muted-foreground">
            GSD ID {stationName.gsdId}
          </div>
        ) : null}
        <h1 className="break-words text-xl font-bold tracking-tight">
          {stationName.name}
        </h1>
        <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground">
          <span className="inline-flex min-w-0 items-start gap-1">
            <Building2 className="mt-[3px] h-3.5 w-3.5 shrink-0" />
            <span className="min-w-0 break-words">{companyName || "—"}</span>
          </span>
          {contactName ? (
            <span className="inline-flex min-w-0 items-start gap-1">
              <User className="mt-[3px] h-3.5 w-3.5 shrink-0" />
              <span className="min-w-0 break-words">{contactName}</span>
            </span>
          ) : null}
          {site.address ? (
            <span className="inline-flex min-w-0 items-start gap-1">
              <MapPin className="mt-[3px] h-3.5 w-3.5 shrink-0" />
              <span className="min-w-0 break-words">
                {site.address}
                {mapHref ? (
                  // The padding and the margin that undoes it make the word a
                  // thumb-sized target without moving the line it sits in.
                  <a
                    href={mapHref}
                    target="_blank"
                    rel="noreferrer"
                    className="-my-2 ml-1 inline-block whitespace-nowrap rounded-sm py-2 font-medium text-primary hover:underline active:opacity-70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:-my-3 pointer-coarse:px-1 pointer-coarse:py-3"
                  >
                    (แผนที่)
                  </a>
                ) : null}
              </span>
            </span>
          ) : null}
        </div>
      </div>

      {/* The asset table is what this page is for, so it gets the full width;
          the two short lists share the row underneath. */}
      <div className="space-y-6">
        {/* Assets. The card is the container the table's two optional columns
            measure; the dialog is outside it, free to cover the screen. */}
        <Card className="@container">
          <CardHeader className="flex-row flex-wrap items-center justify-between gap-x-3 gap-y-2">
            <CardTitle className="whitespace-nowrap">
              Asset{" "}
              <span className="text-sm font-normal text-muted-foreground">
                ({equipment.length})
              </span>
            </CardTitle>
            <div className="flex items-center gap-2">
              <DataTableFilterToggle table={assetTable} tableOnly />
              <Button onClick={openCreate}>
                <Plus className="h-4 w-4" /> เพิ่ม Asset
              </Button>
            </div>
          </CardHeader>
          <CardContent>
            {/* Asset groups (within this site) */}
            <div className="mb-3 flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1 whitespace-nowrap text-xs font-medium text-muted-foreground">
                <Layers className="h-3.5 w-3.5" /> กลุ่ม Asset:
              </span>
              {groups.length === 0 ? (
                <span className="text-xs text-muted-foreground">ยังไม่มีกลุ่ม</span>
              ) : (
                groups.map((g) => (
                  <span
                    key={g.id}
                    className="inline-flex max-w-full items-center rounded-full border border-border bg-muted/40 pl-3 pr-0.5 text-xs pointer-coarse:text-sm"
                  >
                    <span className="min-w-0 truncate">{g.name}</span>
                    <span className="ml-1 mr-0.5 text-muted-foreground">({groupCount(g.id)})</span>
                    {/* Two round buttons, each a full target: as bare icons
                        4px apart, delete answers for rename under a thumb. */}
                    <button
                      type="button"
                      onClick={() => renameGroup(g)}
                      className={cn(groupButton, "hover:text-primary")}
                      aria-label={`เปลี่ยนชื่อกลุ่ม ${g.name}`}
                      title="เปลี่ยนชื่อกลุ่ม"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => removeGroup(g)}
                      className={cn(groupButton, "hover:text-destructive")}
                      aria-label={`ลบกลุ่ม ${g.name}`}
                      title="ลบกลุ่ม"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </span>
                ))
              )}
              <Button variant="outline" size="sm" onClick={addGroup} disabled={pending}>
                <Plus className="h-4 w-4" /> เพิ่มกลุ่ม
              </Button>
            </div>

            {/* Bulk assignment bar — appears when assets are selected */}
            {selected.size > 0 ? (
              <div className="mb-3 flex flex-wrap items-center gap-2 rounded-md border border-primary/30 bg-accent/40 px-3 py-2 text-sm">
                <span className="whitespace-nowrap font-medium">
                  เลือกไว้ {selected.size} รายการ
                </span>
                <span className="whitespace-nowrap text-muted-foreground">→ ย้ายเข้ากลุ่ม:</span>
                {/* As tall as the small buttons beside it, for a mouse and
                    under a thumb alike. */}
                <Select
                  value={bulkGroup}
                  onChange={(e) => setBulkGroup(e.target.value)}
                  aria-label="กลุ่มที่จะย้ายเข้า"
                  className="h-8 w-auto max-w-full pointer-coarse:h-10"
                >
                  <option value="">— เลือกกลุ่ม —</option>
                  {groups.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))}
                </Select>
                <Button
                  size="sm"
                  disabled={pending || !bulkGroup}
                  onClick={() => assignSelected(bulkGroup)}
                >
                  ย้ายเข้ากลุ่ม
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={pending}
                  onClick={() => assignSelected(null)}
                  title="นำ Asset ที่เลือกออกจากกลุ่ม"
                >
                  เอาออกจากกลุ่ม
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  className="ml-auto"
                  onClick={() => setSelected(new Set())}
                >
                  ล้างการเลือก
                </Button>
              </div>
            ) : null}

            {equipment.length === 0 ? (
              <p className="py-6 text-center text-sm text-muted-foreground">
                ยังไม่มี Asset ในไซต์นี้
              </p>
            ) : (
              // The frame sits inside this card already, so it drops its own
              // shadow; it brings the sideways scroll, the pager, and the
              // point a page change scrolls back to.
              <DataTableFrame table={assetTable} className="shadow-none">
                <DataTableHead
                  table={assetTable}
                  sourceRows={equipment}
                  leading={
                    <th className="w-px py-0 pl-2 pr-0 font-normal">
                      <label className={checkTarget}>
                        <input
                          type="checkbox"
                          className="h-4 w-4 accent-[color:var(--primary)]"
                          checked={allSelected}
                          onChange={toggleAll}
                          aria-label="เลือกทั้งหมด"
                          title="เลือกทั้งหมด"
                        />
                      </label>
                    </th>
                  }
                />
                <tbody>
                  {visibleAssets.map((eq) => {
                    const wEnd = warrantyEnd(eq.warranty_start, eq.warranty_months);
                    const wState = warrantyState(wEnd);
                    const price = priceByAsset[eq.id];
                    const kind =
                      eq.asset_type === "project" ? "โครงการ" : catLabel(eq.category);
                    const makeModel =
                      eq.asset_type === "object"
                        ? [eq.brand, eq.model].filter(Boolean).join(" ")
                        : "";
                    return (
                      <tr
                        key={eq.id}
                        className={cn(
                          "group border-b border-border last:border-0 hover:bg-muted/30",
                          selected.has(eq.id) && "bg-accent/30"
                        )}
                      >
                        <td className="w-px py-0 pl-2 pr-0">
                          <label className={checkTarget}>
                            <input
                              type="checkbox"
                              className="h-4 w-4 accent-[color:var(--primary)]"
                              checked={selected.has(eq.id)}
                              onChange={() => toggleOne(eq.id)}
                              aria-label={`เลือก ${eq.name}`}
                            />
                          </label>
                        </td>
                        <td className="whitespace-nowrap px-4 py-2 font-mono text-xs text-muted-foreground">
                          {assetCode(eq.code)}
                        </td>
                        <td className="px-4 py-2">
                          <div className="flex min-w-[10rem] items-start gap-2">
                            {eq.asset_type === "project" ? (
                              <FolderKanban className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
                            ) : (
                              <Box className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
                            )}
                            {price != null ? (
                              // The dotted underline promises a tooltip, so it
                              // is only drawn where hovering exists; a touch
                              // screen reads the price on its own line below.
                              <span className="group/price relative min-w-0 break-words font-medium can-hover:cursor-help can-hover:underline can-hover:decoration-muted-foreground/50 can-hover:decoration-dotted can-hover:underline-offset-2">
                                {eq.name}
                                <span className="pointer-events-none absolute left-0 top-full z-10 mt-1 hidden whitespace-nowrap rounded-md border border-border bg-card px-2.5 py-1.5 text-xs font-normal text-card-foreground shadow-md group-hover/price:block">
                                  ราคาขาย:{" "}
                                  <span className="font-semibold text-foreground">
                                    {formatCurrency(price)}
                                  </span>
                                </span>
                              </span>
                            ) : (
                              <span className="min-w-0 break-words font-medium">{eq.name}</span>
                            )}
                          </div>
                          {/* The kind and the delivery date ride here while
                              their own columns are hidden. */}
                          <div
                            className={cn(
                              "break-words pl-6 text-xs text-muted-foreground",
                              !makeModel && "@4xl:hidden"
                            )}
                          >
                            <span className="@4xl:hidden">
                              {kind}
                              {makeModel ? " · " : ""}
                            </span>
                            {makeModel}
                          </div>
                          {eq.install_date ? (
                            <div className="whitespace-nowrap pl-6 text-xs text-muted-foreground @4xl:hidden">
                              ส่งมอบวันแรก {fmtDate(eq.install_date)}
                            </div>
                          ) : null}
                          {price != null ? (
                            <div className="whitespace-nowrap pl-6 text-xs text-muted-foreground can-hover:hidden">
                              ราคาขาย:{" "}
                              <span className="font-medium text-foreground">
                                {formatCurrency(price)}
                              </span>
                            </div>
                          ) : null}
                        </td>
                        <td className="hidden px-4 py-2 text-muted-foreground @4xl:table-cell">
                          {kind}
                        </td>
                        <td className="px-4 py-2">
                          {groupName(eq.group_id) ? (
                            // A group's name is free text: it may wrap.
                            <Badge tone="primary" className="whitespace-normal">
                              <Layers className="h-3 w-3 shrink-0" /> {groupName(eq.group_id)}
                            </Badge>
                          ) : (
                            <span className="text-xs text-muted-foreground">—</span>
                          )}
                        </td>
                        <td className="break-words px-4 py-2 font-mono text-xs text-muted-foreground">
                          {assetId(eq)}
                        </td>
                        <td className="hidden whitespace-nowrap px-4 py-2 text-xs text-muted-foreground @4xl:table-cell">
                          {eq.install_date ? fmtDate(eq.install_date) : "—"}
                        </td>
                        <td className="px-4 py-2">
                          {wState === "none" ? (
                            <span className="text-xs text-muted-foreground">—</span>
                          ) : (
                            <Badge tone={wState === "active" ? "success" : "danger"}>
                              {wState === "active" ? "ในประกันถึง " : "หมดประกัน "}
                              {wEnd ? fmtDate(wEnd) : ""}
                            </Badge>
                          )}
                        </td>
                        <td className="px-4 py-2">
                          <div className="row-actions flex justify-end gap-1">
                            <Button
                              variant="ghost"
                              size="icon"
                              aria-label={`แก้ไข ${eq.name}`}
                              title="แก้ไข"
                              onClick={() => openEdit(eq)}
                            >
                              <Pencil className="h-4 w-4" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon"
                              aria-label={`ลบ ${eq.name}`}
                              title="ลบ"
                              onClick={() => remove(eq)}
                            >
                              <Trash2 className="h-4 w-4 text-destructive" />
                            </Button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                  <DataTableNoMatch table={assetTable} extraColumns={1} />
                </tbody>
              </DataTableFrame>
            )}
          </CardContent>
        </Card>

        {/* Related warranties + contracts */}
        <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
          <Card className="min-w-0">
            <CardHeader className="flex-row items-center justify-between gap-2">
              <CardTitle className="flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 shrink-0 text-primary" /> การรับประกัน
              </CardTitle>
              {/* Opens the list already narrowed to this site — the question
                  being asked here is about this site, not about the sixty. */}
              <Link href={`/warranties?site=${site.id}`} className={manageLink}>
                จัดการ
              </Link>
            </CardHeader>
            <CardContent>
              {warranties.length === 0 ? (
                <p className="text-sm text-muted-foreground">ยังไม่มี</p>
              ) : (
                <ul className="space-y-2 text-sm">
                  {warranties.map((w) => (
                    <li key={w.id} className="flex items-center justify-between gap-2">
                      <span className="min-w-0 truncate">{w.title}</span>
                      <span className="whitespace-nowrap text-xs text-muted-foreground">
                        {w.end_date ? fmtDate(w.end_date) : "—"}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>

          <Card className="min-w-0">
            <CardHeader className="flex-row items-center justify-between gap-2">
              <CardTitle className="flex items-center gap-2">
                <Repeat className="h-4 w-4 shrink-0 text-primary" /> สัญญาบริการ
              </CardTitle>
              <Link href={`/service-contracts?site=${site.id}`} className={manageLink}>
                จัดการ
              </Link>
            </CardHeader>
            <CardContent>
              {contracts.length === 0 ? (
                <p className="text-sm text-muted-foreground">ยังไม่มี</p>
              ) : (
                <ul className="-my-1 text-sm">
                  {contracts.map((c) => (
                    <li key={c.id}>
                      {/* The whole row opens the contract, not just its title. */}
                      <Link
                        href={`/service-contracts/${c.id}`}
                        className="group/row -mx-2 flex min-h-9 items-center justify-between gap-2 rounded-md px-2 py-1 transition-colors hover:bg-muted active:bg-muted/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:min-h-11"
                      >
                        <span className="min-w-0 truncate group-hover/row:text-primary">
                          {c.title}
                        </span>
                        <Badge tone={c.status === "active" ? "success" : "muted"}>
                          {c.status === "active" ? "ใช้งาน" : c.status}
                        </Badge>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        </div>
      </div>

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={editing ? "แก้ไข Asset" : "เพิ่ม Asset"}
        // Ten-odd fields: on a phone this size opens as a full sheet with the
        // buttons held at the bottom, in place of a short card to scroll in.
        size="lg"
      >
        <form onSubmit={submit} className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <Label htmlFor="asset_type">ชนิด Asset</Label>
              <Select
                id="asset_type"
                value={form.asset_type}
                onChange={(e) =>
                  setForm({ ...form, asset_type: e.target.value as AssetType })
                }
              >
                <option value="object">วัตถุ (มี Serial Number)</option>
                <option value="project">โครงการ (มีเลขโครงการ)</option>
              </Select>
            </div>
            <div>
              <Label htmlFor="eqname">ชื่อ Asset *</Label>
              <Input
                id="eqname"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                required
                autoFocus
              />
            </div>
          </div>

          {isProject ? (
            <div>
              <Label htmlFor="project_number">เลขที่โครงการ (Asset ID)</Label>
              <Input
                id="project_number"
                value={form.project_number}
                onChange={(e) => setForm({ ...form, project_number: e.target.value })}
                placeholder="เช่น PRJ-2026-001"
                autoCorrect="off"
                spellCheck={false}
              />
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <Label htmlFor="category">ชนิดเครื่อง</Label>
                  <Combobox
                    allowCustom
                    id="category"
                    value={form.category}
                    onChange={(category) => setForm({ ...form, category })}
                    placeholder="เลือกหรือพิมพ์ชนิดเครื่อง"
                    options={categoryOptions}
                  />
                </div>
                <div>
                  <Label htmlFor="serial_number">Serial number (Asset ID)</Label>
                  <Input
                    id="serial_number"
                    value={form.serial_number}
                    onChange={(e) => setForm({ ...form, serial_number: e.target.value })}
                    autoCorrect="off"
                    spellCheck={false}
                  />
                </div>
              </div>
              <div>
                <Label htmlFor="asset_tag">เลขครุภัณฑ์ (QR Code)</Label>
                <Input
                  id="asset_tag"
                  value={form.asset_tag}
                  onChange={(e) => setForm({ ...form, asset_tag: e.target.value })}
                  placeholder="เลขที่ติดอยู่บนเครื่อง เช่น Shell-001"
                  autoCorrect="off"
                  spellCheck={false}
                />
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <Label htmlFor="brand">ยี่ห้อ</Label>
                  <Input
                    id="brand"
                    value={form.brand}
                    onChange={(e) => setForm({ ...form, brand: e.target.value })}
                  />
                </div>
                <div>
                  <Label htmlFor="model">รุ่น</Label>
                  <Input
                    id="model"
                    value={form.model}
                    onChange={(e) => setForm({ ...form, model: e.target.value })}
                  />
                </div>
              </div>
            </>
          )}

          <div>
            <Label htmlFor="group_id">กลุ่ม Asset</Label>
            <Select
              id="group_id"
              value={form.group_id}
              onChange={(e) => setForm({ ...form, group_id: e.target.value })}
            >
              <option value="">— ไม่มีกลุ่ม —</option>
              {groups.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </Select>
            {groups.length === 0 ? (
              <p className="mt-1 text-xs text-muted-foreground">
                ยังไม่มีกลุ่มในไซต์นี้ — สร้างได้ที่ปุ่ม “เพิ่มกลุ่ม” เหนือรายการ Asset
              </p>
            ) : null}
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <Label htmlFor="warranty_start">ประกันเริ่ม</Label>
              <Input
                id="warranty_start"
                type="date"
                value={form.warranty_start}
                onChange={(e) => setForm({ ...form, warranty_start: e.target.value })}
              />
            </div>
            <div>
              <Label htmlFor="warranty_months">ประกัน (เดือน)</Label>
              <Input
                id="warranty_months"
                type="number"
                inputMode="numeric"
                min="0"
                value={form.warranty_months}
                onChange={(e) => setForm({ ...form, warranty_months: e.target.value })}
                placeholder="เช่น 24"
                aria-describedby="warranty_months_hint"
              />
              <p id="warranty_months_hint" className="mt-1 text-xs text-muted-foreground">
                24 = 2 ปี, 120 = 10 ปี
              </p>
            </div>
            <div>
              <Label htmlFor="install_date">วันส่งมอบวันแรก</Label>
              <Input
                id="install_date"
                type="date"
                value={form.install_date}
                onChange={(e) => setForm({ ...form, install_date: e.target.value })}
              />
            </div>
          </div>

          <div>
            <Label htmlFor="eqnotes">หมายเหตุ</Label>
            <Textarea
              id="eqnotes"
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
              {pending ? "กำลังบันทึก…" : editing ? "บันทึกการแก้ไข" : "เพิ่ม Asset"}
            </Button>
          </ModalFooter>
        </form>
      </Modal>
      {changeLog ? <div className="mt-6">{changeLog}</div> : null}
    </div>
  );
}
