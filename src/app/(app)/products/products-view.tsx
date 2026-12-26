"use client";

import { useCallback, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Package, Pencil, Plus, Search, Trash2 } from "lucide-react";
import type { Product } from "@/lib/database.types";
import { PageHeader } from "@/components/app/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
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
import { formatPrice } from "@/lib/utils";
import { saveProduct, deleteProduct } from "./actions";

const EMPTY = {
  sku: "",
  list_code: "",
  name: "",
  category: "",
  barcode: "",
  cost: "",
  price: "",
  unit: "",
  quantity: "",
  description: "",
  active: "true",
  company_id: "",
};

/** What is in stock, with its unit ("12 EA"); a dash when it is not counted. */
const stock = (p: Product) =>
  p.quantity != null ? `${p.quantity} ${p.unit || ""}`.trim() : "—";

/** Its number on the price list, then the part number: "(F4) 908698". */
const codes = (p: Product) =>
  [p.list_code ? `(${p.list_code})` : "", p.sku].filter(Boolean).join(" ");

export function ProductsView({
  products,
  companies,
}: {
  products: Product[];
  /** Customers, for whose price list a product is. */
  companies: { id: string; name: string }[];
}) {
  const companyName = useMemo(() => new Map(companies.map((c) => [c.id, c.name])), [companies]);
  const customer = useCallback(
    (p: Product) => (p.company_id ? companyName.get(p.company_id) ?? null : null),
    [companyName]
  );
  const companyOptions = useMemo(
    () => companies.map((c) => ({ value: c.id, label: c.name })),
    [companies]
  );
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Product | null>(null);
  const [form, setForm] = useState(EMPTY);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return products;
    return products.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        (p.sku || "").toLowerCase().includes(q) ||
        (p.list_code || "").toLowerCase() === q ||
        (p.category || "").toLowerCase().includes(q) ||
        (customer(p) || "").toLowerCase().includes(q)
    );
  }, [products, query, customer]);

  const columns = useMemo<ColumnDef<Product>[]>(
    () => [
      {
        key: "name",
        header: "สินค้า",
        sortAccessor: (p) => p.name,
        filter: { kind: "text", accessor: (p) => [p.name, p.sku].filter(Boolean).join(" ") },
      },
      {
        key: "category",
        header: "หมวดหมู่",
        sortAccessor: (p) => p.category,
        filter: { kind: "text", accessor: (p) => p.category },
      },
      {
        key: "company",
        header: "ลูกค้า (Price list)",
        sortAccessor: (p) => customer(p),
        filter: { kind: "select", accessor: (p) => customer(p) ?? "ทั่วไป" },
      },
      {
        key: "cost",
        header: "ทุน",
        className: "text-right",
        sortAccessor: (p) => p.cost,
      },
      {
        key: "price",
        header: "ราคาขาย",
        className: "text-right",
        sortAccessor: (p) => p.price,
      },
      {
        key: "quantity",
        header: "คงเหลือ",
        className: "text-right",
        sortAccessor: (p) => p.quantity,
      },
      { key: "_actions", header: "" },
    ],
    [customer]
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
  function openEdit(p: Product) {
    setEditing(p);
    setForm({
      sku: p.sku || "",
      list_code: p.list_code || "",
      name: p.name,
      category: p.category || "",
      barcode: p.barcode || "",
      cost: p.cost != null ? String(p.cost) : "",
      price: p.price != null ? String(p.price) : "",
      unit: p.unit || "",
      quantity: p.quantity != null ? String(p.quantity) : "",
      description: p.description || "",
      active: p.active ? "true" : "false",
      company_id: p.company_id || "",
    });
    setError(null);
    setOpen(true);
  }
  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    startTransition(async () => {
      const res = await saveProduct({
        id: editing?.id,
        sku: form.sku,
        list_code: form.list_code,
        name: form.name,
        category: form.category,
        barcode: form.barcode,
        cost: form.cost,
        price: form.price,
        unit: form.unit,
        quantity: form.quantity,
        description: form.description,
        active: form.active === "true",
        company_id: form.company_id || null,
      });
      if (!res.ok) return setError(res.error);
      setOpen(false);
      router.refresh();
    });
  }
  function remove(p: Product) {
    if (!confirm(`ลบสินค้า "${p.name}"?`)) return;
    startTransition(async () => {
      const res = await deleteProduct(p.id);
      if (!res.ok) alert(res.error);
      else router.refresh();
    });
  }

  return (
    <div>
      <PageHeader title="สินค้า" subtitle="แคตตาล็อกสินค้า/อุปกรณ์และราคา">
        <Button onClick={openCreate}>
          <Plus className="h-4 w-4" /> เพิ่มสินค้า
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
              placeholder="ค้นหาสินค้า / SKU…"
              aria-label="ค้นหาสินค้า"
              enterKeyHint="search"
              className="pl-9"
            />
          </div>
          <DataTableSortSelect table={table} />
          <DataTableFilterToggle table={table} />
        </div>

        {products.length === 0 ? (
          <EmptyState
            icon={Package}
            title="ยังไม่มีสินค้า"
            description="เพิ่มสินค้าเข้าแคตตาล็อก"
            action={
              <Button onClick={openCreate}>
                <Plus className="h-4 w-4" /> เพิ่มสินค้า
              </Button>
            }
          />
        ) : (
          <>
            <DataTableCardFilters table={table} sourceRows={products} />
            {/* A product has no page of its own: the card opens the form. */}
            <div className={listCardsClass}>
              {table.rows.map((p) => (
                <ListCard
                  key={p.id}
                  onClick={() => openEdit(p)}
                  code={codes(p) || undefined}
                  title={p.name}
                  badges={!p.active ? <Badge tone="muted">ปิดขาย</Badge> : undefined}
                  meta={
                    p.category || customer(p) || p.cost != null || p.quantity != null ? (
                      <>
                        {p.category ? <span>{p.category}</span> : null}
                        {customer(p) ? <span>{customer(p)}</span> : null}
                        {p.cost != null || p.quantity != null ? (
                          <span className="tabular-nums">
                            {[
                              p.cost != null ? `ทุน ${formatPrice(p.cost)}` : null,
                              p.quantity != null ? `คงเหลือ ${stock(p)}` : null,
                            ]
                              .filter(Boolean)
                              .join(" · ")}
                          </span>
                        ) : null}
                      </>
                    ) : undefined
                  }
                  footer={
                    p.price != null ? (
                      <>
                        ราคาขาย{" "}
                        <span className="whitespace-nowrap text-sm font-medium tabular-nums text-foreground">
                          {formatPrice(p.price)}
                        </span>
                      </>
                    ) : undefined
                  }
                  actions={
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => remove(p)}
                      aria-label={`ลบ ${p.name}`}
                      title="ลบ"
                    >
                      <Trash2 className="h-4 w-4 text-destructive" />
                    </Button>
                  }
                />
              ))}
              <DataTableCardsFooter table={table} />
            </div>

            <DataTableFrame
              table={table}
              className={listTableClass}
              tableClassName="min-w-[56rem]"
            >
              <DataTableHead
                table={table}
                sourceRows={products}
                headClassName="uppercase tracking-wide"
              />
              <tbody>
                {table.rows.map((p) => (
                  <tr
                    key={p.id}
                    className="group border-b border-border last:border-0 hover:bg-muted/30"
                  >
                    <td className="px-4 py-3">
                      <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                        <span className="min-w-0 break-words font-medium">{p.name}</span>
                        {!p.active ? <Badge tone="muted">ปิดขาย</Badge> : null}
                      </div>
                      {codes(p) ? (
                        <div className="font-mono text-xs text-muted-foreground [overflow-wrap:anywhere]">
                          {codes(p)}
                        </div>
                      ) : null}
                    </td>
                    <td className="break-words px-4 py-3 text-muted-foreground">
                      {p.category || "—"}
                    </td>
                    <td className="break-words px-4 py-3 text-muted-foreground">
                      {customer(p) || "ทั่วไป"}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums text-muted-foreground">
                      {formatPrice(p.cost)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right font-medium tabular-nums">
                      {formatPrice(p.price)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums text-muted-foreground">
                      {stock(p)}
                    </td>
                    <td className="px-4 py-2">
                      <div className="row-actions flex justify-end gap-1">
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => openEdit(p)}
                          aria-label={`แก้ไข ${p.name}`}
                          title="แก้ไข"
                        >
                          <Pencil className="h-4 w-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => remove(p)}
                          aria-label={`ลบ ${p.name}`}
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
        title={editing ? "แก้ไขสินค้า" : "เพิ่มสินค้า"}
        size="lg"
      >
        <form onSubmit={submit} className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <Label htmlFor="name">ชื่อสินค้า *</Label>
              <Input
                id="name"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                required
                autoFocus
              />
            </div>
            <div>
              <Label htmlFor="sku">รหัสสินค้า (SKU)</Label>
              <Input
                id="sku"
                value={form.sku}
                onChange={(e) => setForm({ ...form, sku: e.target.value })}
                autoCorrect="off"
                spellCheck={false}
              />
            </div>
          </div>
          <div>
            <Label htmlFor="company_id">ลูกค้า (Price list ของ)</Label>
            <Combobox
              id="company_id"
              options={companyOptions}
              value={form.company_id}
              onChange={(v) => setForm({ ...form, company_id: v })}
              placeholder="ทั่วไป — ใช้ได้กับทุกลูกค้า"
            />
            <p className="mt-1 text-xs text-muted-foreground">
              ใบสั่งงานของลูกค้ารายนี้จะเห็นราคานี้ในคลังอะไหล่ ลูกค้ารายอื่นจะไม่เห็น
            </p>
          </div>
          {form.company_id ? (
            <div>
              <Label htmlFor="list_code">เลขที่รายการใน Price list</Label>
              <Input
                id="list_code"
                value={form.list_code}
                onChange={(e) => setForm({ ...form, list_code: e.target.value })}
                placeholder="เช่น 2.1 หรือ F4 — พิมพ์หน้าชื่อรายการในใบเสนอราคา"
                autoCorrect="off"
                spellCheck={false}
              />
            </div>
          ) : null}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <Label htmlFor="category">หมวดหมู่</Label>
              <Input
                id="category"
                value={form.category}
                onChange={(e) => setForm({ ...form, category: e.target.value })}
              />
            </div>
            <div>
              <Label htmlFor="barcode">บาร์โค้ด</Label>
              <Input
                id="barcode"
                value={form.barcode}
                onChange={(e) => setForm({ ...form, barcode: e.target.value })}
                autoCorrect="off"
                spellCheck={false}
              />
            </div>
          </div>
          {/* Four short fields: two to a row still fit a phone. The number
              fields take whole numbers only (no step), hence the digit pad. */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div>
              <Label htmlFor="cost">ทุน</Label>
              <Input
                id="cost"
                type="number"
                inputMode="numeric"
                value={form.cost}
                onChange={(e) => setForm({ ...form, cost: e.target.value })}
              />
            </div>
            <div>
              <Label htmlFor="price">ราคาขาย</Label>
              <Input
                id="price"
                type="number"
                inputMode="numeric"
                value={form.price}
                onChange={(e) => setForm({ ...form, price: e.target.value })}
              />
            </div>
            <div>
              <Label htmlFor="quantity">จำนวน</Label>
              <Input
                id="quantity"
                type="number"
                inputMode="numeric"
                value={form.quantity}
                onChange={(e) => setForm({ ...form, quantity: e.target.value })}
              />
            </div>
            <div>
              <Label htmlFor="unit">หน่วย</Label>
              <Input
                id="unit"
                value={form.unit}
                onChange={(e) => setForm({ ...form, unit: e.target.value })}
                placeholder="EA"
              />
            </div>
          </div>
          <div>
            <Label htmlFor="description">คำอธิบาย</Label>
            <Textarea
              id="description"
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
            />
          </div>
          <div>
            <Label htmlFor="active">สถานะ</Label>
            <Select
              id="active"
              value={form.active}
              onChange={(e) => setForm({ ...form, active: e.target.value })}
            >
              <option value="true">เปิดขาย</option>
              <option value="false">ปิดขาย</option>
            </Select>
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
              {pending ? "กำลังบันทึก…" : editing ? "บันทึกการแก้ไข" : "เพิ่มสินค้า"}
            </Button>
          </ModalFooter>
        </form>
      </Modal>
    </div>
  );
}
