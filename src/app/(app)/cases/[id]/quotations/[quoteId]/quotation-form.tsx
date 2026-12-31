"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowDown, ArrowLeft, ArrowUp, Loader2, Plus, Printer, Save, Trash2, Truck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Combobox } from "@/components/ui/combobox";
import { DatePicker } from "@/components/ui/date-picker";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { LinkPending } from "@/components/ui/link-pending";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { lineAmount, quoteTotals, type QuoteFields, type QuoteLine } from "@/lib/quotation";
import { KM_FROM_BANGKOK, chargedKm } from "@/lib/travel-km";
import { deleteQuotation, saveQuotation } from "../actions";

export type PriceItem = {
  id: string;
  list_code: string | null;
  sku: string | null;
  name: string;
  unit: string | null;
  price: number | null;
  category: string | null;
};

/** Someone with a signature on their profile. */
export type Signer = { id: string; full_name: string | null; email: string | null };

/** As typed: a number field that is half-typed ("13.") is not yet a number. */
type DraftLine = Omit<QuoteLine, "qty" | "unit_price"> & {
  key: number;
  qty: string;
  unit_price: string;
};
type TextField = {
  [K in keyof QuoteFields]: QuoteFields[K] extends string ? K : never;
}[keyof QuoteFields];

const money = (n: number) =>
  n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const toNum = (s: string) => (s.trim() === "" ? NaN : Number(s.replace(/,/g, "")));
/** For the running total, where a line not filled in yet counts as nothing. */
const orZero = (s: string) => {
  const n = toNum(s);
  return Number.isFinite(n) && n >= 0 ? n : 0;
};

const PROVINCES = Object.keys(KM_FROM_BANGKOK)
  .sort((a, b) => a.localeCompare(b, "th"))
  .map((p) => ({ value: p, label: p, hint: `${KM_FROM_BANGKOK[p]} กม.` }));

let nextKey = 0;
const draftOf = (l: QuoteLine): DraftLine => ({
  ...l,
  key: nextKey++,
  qty: String(l.qty),
  unit_price: String(l.unit_price),
});
const lineOf = (p: PriceItem, qty: number, note = ""): DraftLine =>
  draftOf({
    product_id: p.id,
    code: p.list_code ?? "",
    name: p.name,
    note,
    qty,
    unit: p.unit ?? "",
    unit_price: Number(p.price ?? 0),
  });

export function QuotationForm({
  caseId,
  caseCode,
  quoteId,
  initial,
  items,
  isShell,
  signers,
  province: siteProvince,
}: {
  caseId: string;
  caseCode: string | null;
  /** Null while it has not been saved yet. */
  quoteId: string | null;
  initial: QuoteFields;
  items: PriceItem[];
  isShell: boolean;
  signers: Signer[];
  /** Where the station is, read from its address. */
  province: string | null;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState(initial);
  const [lines, setLines] = useState<DraftLine[]>(() => initial.lines.map(draftOf));
  const [discount, setDiscount] = useState(String(initial.discount_pct));
  const [vat, setVat] = useState(String(initial.vat_pct));
  const [province, setProvince] = useState(siteProvince ?? "");

  const options = useMemo(
    () =>
      items.map((p) => ({
        value: p.id,
        label: `${p.list_code ? `(${p.list_code}) ` : ""}${p.name}`,
        hint: [p.price != null ? `${money(Number(p.price))} บาท` : null, p.sku, p.category]
          .filter(Boolean)
          .join(" · "),
      })),
    [items]
  );
  // Shell's numbers: on another customer's list they would be something else.
  const flat = isShell ? items.find((p) => p.list_code === "4.1") : undefined;
  const perKm = isShell ? items.find((p) => p.list_code === "4.2") : undefined;

  const totals = quoteTotals(
    lines.map((l) => ({ qty: orZero(l.qty), unit_price: orZero(l.unit_price) })),
    Math.min(100, orZero(discount)),
    Math.min(100, orZero(vat))
  );

  const setLine = (key: number, patch: Partial<DraftLine>) =>
    setLines((all) => all.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  function move(i: number, by: number) {
    setLines((all) => {
      const next = [...all];
      const [l] = next.splice(i, 1);
      next.splice(i + by, 0, l);
      return next;
    });
  }

  /** The flat charge, and the kilometres past the first 50 upcountry. Pressed
   *  again it replaces what it added, so a changed province is not charged twice. */
  function addTravel() {
    if (!flat || !perKm || !province) return;
    const far = chargedKm(province);
    setLines((all) => [
      ...all.filter((l) => l.product_id !== flat.id && l.product_id !== perKm.id),
      lineOf(flat, 1),
      ...(far ? [lineOf(perKm, far.charged, far.note)] : []),
    ]);
  }

  function save(thenPrint: boolean) {
    setError(null);
    startTransition(async () => {
      const res = await saveQuotation(caseId, quoteId, {
        ...form,
        discount_pct: toNum(discount),
        vat_pct: toNum(vat),
        lines: lines.map((l) => ({
          product_id: l.product_id,
          code: l.code,
          name: l.name,
          note: l.note,
          qty: toNum(l.qty),
          unit: l.unit,
          unit_price: toNum(l.unit_price),
        })),
      });
      if (!res.ok) return setError(res.error);
      const base = `/cases/${caseId}/quotations/${res.id}`;
      if (thenPrint) router.push(`${base}/print`);
      else if (!quoteId) router.replace(base);
      else router.refresh();
    });
  }
  function remove() {
    if (!quoteId || !confirm(`ลบใบเสนอราคา ${initial.quote_no}?`)) return;
    startTransition(async () => {
      const res = await deleteQuotation(caseId, quoteId);
      if (!res.ok) return setError(res.error);
      router.push(`/cases/${caseId}`);
    });
  }

  /** A plain text field of the document. Called, not rendered as a component,
   *  so a keystroke does not remount the input. */
  const field = (k: TextField, label: string, long = false) => {
    const props = {
      id: k,
      value: form[k],
      onChange: (e: { target: { value: string } }) =>
        setForm((f) => ({
          ...f,
          [k]: e.target.value,
          // Another name must not be left standing under this person's signature.
          ...(k === "prepared_by" || k === "approved_by" ? { [`${k}_id`]: "" } : null),
        })),
    };
    return (
      <div key={k} className="min-w-0">
        <Label htmlFor={k}>{label}</Label>
        {long ? <Textarea rows={2} {...props} /> : <Input {...props} />}
      </div>
    );
  };

  const signature = (k: "prepared_by_id" | "approved_by_id", label: string) => (
    <div className="min-w-0">
      <Label htmlFor={k}>{label}</Label>
      <Select
        id={k}
        value={form[k]}
        onChange={(e) => setForm((f) => ({ ...f, [k]: e.target.value }))}
      >
        <option value="">ไม่ใส่ลายเซ็น</option>
        {signers.map((s) => (
          <option key={s.id} value={s.id}>
            {s.full_name || s.email}
          </option>
        ))}
      </Select>
    </div>
  );

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        save(false);
      }}
      className="space-y-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <Link
            href={`/cases/${caseId}`}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-foreground"
          >
            <LinkPending>
              <ArrowLeft className="h-4 w-4" />
            </LinkPending>
            กลับไปที่เคส {caseCode ?? ""}
          </Link>
          <h1 className="mt-1 text-xl font-bold tracking-tight">
            {quoteId ? `ใบเสนอราคา ${initial.quote_no}` : "สร้างใบเสนอราคา"}
          </h1>
        </div>
        <div className="flex flex-wrap gap-2">
          {quoteId ? (
            <Button type="button" variant="ghost" onClick={remove} disabled={pending}>
              <Trash2 className="h-4 w-4 text-destructive" /> ลบ
            </Button>
          ) : null}
          <Button type="submit" variant="outline" disabled={pending}>
            <Save className="h-4 w-4" /> บันทึก
          </Button>
          <Button type="button" onClick={() => save(true)} disabled={pending}>
            {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Printer className="h-4 w-4" />}
            บันทึกและดูเอกสาร
          </Button>
        </div>
      </div>
      {error ? (
        <p role="alert" className="break-words rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">
          {error}
        </p>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>หัวเอกสาร</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="min-w-0">
              {field("quote_no", "เลขที่ใบเสนอราคา *")}
              {!quoteId ? (
                <p className="mt-1 text-xs text-muted-foreground">
                  รันให้อัตโนมัติ เริ่ม 0001 ใหม่ทุกเดือน
                </p>
              ) : null}
            </div>
            <div className="min-w-0">
              <Label htmlFor="issue_date">วันที่ออก *</Label>
              <DatePicker
                id="issue_date"
                withTime={false}
                // With a time, or the picker would read the day as UTC.
                value={form.issue_date ? `${form.issue_date}T00:00` : ""}
                onChange={(v) => setForm((f) => ({ ...f, issue_date: v.slice(0, 10) }))}
              />
            </div>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {field("customer_name", "Company *")}
            {field("attention", "Attention")}
            {field("tel", "Tel")}
            {field("mobile", "Mobile")}
          </div>
          {field("address", "Address")}
          {field("subject", "Subject", true)}
          {!quoteId && !initial.subject ? (
            <p className="text-xs text-muted-foreground">
              {isShell
                ? "บันทึกของเคสไม่ได้ขึ้นต้นด้วยอาการจาก Shell (WF_UNW) — กรอก Subject และ Description เอง"
                : "เคสนี้ไม่มีบันทึกอาการ — กรอก Subject และ Description เอง"}
            </p>
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>รายการ ({lines.length})</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
            <div className="min-w-0">
              <Label htmlFor="add_item">{isShell ? "เพิ่มจาก Price list ของ Shell" : "เพิ่มจากรายการสินค้า"}</Label>
              <Combobox
                id="add_item"
                options={options}
                // Always empty: a pick becomes a line below, not a value here.
                value=""
                onChange={(id) => {
                  const p = items.find((x) => x.id === id);
                  if (p) setLines((all) => [...all, lineOf(p, 1)]);
                }}
                placeholder="ค้นหาด้วยเลขรายการ ชื่อ หรือ Part No."
              />
            </div>
            {/* 4.1 and 4.2 are Shell's price list; without them there is no rate. */}
            {flat && perKm ? (
            <div className="min-w-0">
              <Label htmlFor="province">ค่าเดินทาง (4.1 / 4.2) — จังหวัดของสถานี</Label>
              <div className="flex gap-2">
                <Combobox
                  id="province"
                  className="min-w-0 flex-1"
                  options={PROVINCES}
                  value={province}
                  onChange={setProvince}
                  placeholder="เลือกจังหวัด"
                />
                <Button
                  type="button"
                  variant="outline"
                  onClick={addTravel}
                  disabled={!province}
                >
                  <Truck className="h-4 w-4" /> ใส่ค่าเดินทาง
                </Button>
              </div>
            </div>
            ) : null}
          </div>

          {lines.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">ยังไม่มีรายการ</p>
          ) : (
            <ol className="divide-y divide-border rounded-md border border-border">
              {lines.map((l, i) => (
                <li key={l.key} className="grid grid-cols-2 gap-2 p-3 md:grid-cols-[minmax(0,1fr)_7rem_8rem_8rem_auto]">
                  <div className="col-span-2 min-w-0 space-y-1.5 md:col-span-1">
                    <div className="flex items-center gap-2">
                      <span className="w-5 shrink-0 text-right text-sm text-muted-foreground">{i + 1}</span>
                      <Input
                        aria-label={`เลขรายการ แถว ${i + 1}`}
                        className="w-20 shrink-0"
                        value={l.code}
                        onChange={(e) => setLine(l.key, { code: e.target.value })}
                      />
                      <Input
                        aria-label={`รายละเอียด แถว ${i + 1}`}
                        className="min-w-0 flex-1"
                        value={l.name}
                        onChange={(e) => setLine(l.key, { name: e.target.value })}
                      />
                    </div>
                    <Input
                      aria-label={`หมายเหตุ แถว ${i + 1}`}
                      placeholder="บรรทัดหมายเหตุใต้รายการ (ถ้ามี)"
                      value={l.note}
                      onChange={(e) => setLine(l.key, { note: e.target.value })}
                    />
                  </div>
                  <label className="min-w-0 text-xs text-muted-foreground">
                    จำนวน {l.unit ? `(${l.unit})` : ""}
                    <Input
                      inputMode="decimal"
                      className="text-right"
                      value={l.qty}
                      onChange={(e) => setLine(l.key, { qty: e.target.value })}
                    />
                  </label>
                  <label className="min-w-0 text-xs text-muted-foreground">
                    ราคาต่อหน่วย
                    <Input
                      inputMode="decimal"
                      className="text-right"
                      value={l.unit_price}
                      onChange={(e) => setLine(l.key, { unit_price: e.target.value })}
                    />
                  </label>
                  <div className="self-center text-right text-sm font-medium tabular-nums max-md:text-left">
                    {money(lineAmount({ qty: orZero(l.qty), unit_price: orZero(l.unit_price) }))}
                  </div>
                  <div className="flex items-center justify-end">
                    <Button type="button" variant="ghost" size="icon" aria-label="เลื่อนขึ้น" disabled={i === 0} onClick={() => move(i, -1)}>
                      <ArrowUp className="h-4 w-4" />
                    </Button>
                    <Button type="button" variant="ghost" size="icon" aria-label="เลื่อนลง" disabled={i === lines.length - 1} onClick={() => move(i, 1)}>
                      <ArrowDown className="h-4 w-4" />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label={`ลบแถว ${i + 1}`}
                      onClick={() => setLines((all) => all.filter((x) => x.key !== l.key))}
                    >
                      <Trash2 className="h-4 w-4 text-destructive" />
                    </Button>
                  </div>
                </li>
              ))}
            </ol>
          )}
          <Button
            type="button"
            variant="outline"
            onClick={() =>
              setLines((all) => [
                ...all,
                {
                  ...draftOf({ product_id: null, code: "", name: "", note: "", qty: 1, unit: "", unit_price: 0 }),
                  // Empty, so a price not filled in is refused, not sent as 0.
                  unit_price: "",
                },
              ])
            }
          >
            <Plus className="h-4 w-4" /> เพิ่มรายการเอง
          </Button>

          <div className="ml-auto grid w-full max-w-sm grid-cols-[1fr_auto] items-center gap-x-4 gap-y-1.5 text-sm tabular-nums">
            <span>Total</span>
            <span className="text-right">{money(totals.total)}</span>
            <label className="flex items-center gap-2">
              Special discount
              <Input
                inputMode="decimal"
                aria-label="ส่วนลด (%)"
                className="w-20 text-right"
                value={discount}
                onChange={(e) => setDiscount(e.target.value)}
              />
              %
            </label>
            <span className="text-right">{money(totals.discount)}</span>
            <span>Total after discount</span>
            <span className="text-right">{money(totals.net)}</span>
            <label className="flex items-center gap-2">
              VAT
              <Input
                inputMode="decimal"
                aria-label="VAT (%)"
                className="w-20 text-right"
                value={vat}
                onChange={(e) => setVat(e.target.value)}
              />
              %
            </label>
            <span className="text-right">{money(totals.vat)}</span>
            <span className="font-bold">Grand Total</span>
            <span className="text-right text-base font-bold">{money(totals.grand)}</span>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>สถานีและงาน</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {field("station_name", "Service Station")}
            {field("location_code", "Location Code TH")}
            {field("wo_ref", "W/O Ref.")}
            {field("wo_no", "W/O No.")}
          </div>
          {field("description", "Description", true)}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>เงื่อนไขและผู้ลงนาม</CardTitle>
        </CardHeader>
        <CardContent className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          {field("delivery", "Delivery")}
          {field("payment", "Payment")}
          {field("valid_until", "Valid Until")}
          {field("sale_contact", "Sale Contact")}
          {field("sale_phone", "Phone No.")}
          {field("sale_email", "Email")}
          {field("prepared_by", "Prepared by")}
          {field("prepared_title", "ตำแหน่ง (Prepared)")}
          {signature("prepared_by_id", "ลายเซ็น (Prepared)")}
          {field("approved_by", "Approved by")}
          {field("approved_title", "ตำแหน่ง (Approved)")}
          {signature("approved_by_id", "ลายเซ็น (Approved)")}
        </CardContent>
      </Card>
    </form>
  );
}
