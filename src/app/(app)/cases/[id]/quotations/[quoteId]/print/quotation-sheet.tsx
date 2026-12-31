import type { Quotation } from "@/lib/database.types";
import { COMPANY } from "@/lib/company";
import { lineAmount, quoteTotals } from "@/lib/quotation";
import { cn } from "@/lib/utils";
import { PrintBar } from "../../../../../work-orders/[id]/report/print-button";
import { PAPER, PrintStyles, sarabun } from "../../../../../work-orders/[id]/print-styles";

const money = (n: number) =>
  n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "2026-12-22" → "22/Dec/26", as the form has always dated itself. */
const issued = (day: string) => {
  const [y, m, d] = day.split("-");
  return `${d}/${MONTHS[Number(m) - 1]}/${y.slice(2)}`;
};

/** Empty rows keep the table the height of the form when there are few items. */
const MIN_ROWS = 8;

function Row({
  label,
  children,
  bold,
  labelWidth = "w-[29mm]",
}: {
  label: string;
  children?: React.ReactNode;
  bold?: boolean;
  labelWidth?: string;
}) {
  return (
    <div className="flex">
      <span className={cn("shrink-0", labelWidth)}>{label}</span>
      <span className={cn("min-w-0 flex-1 whitespace-pre-line break-words", bold && "font-semibold")}>
        {children}
      </span>
    </div>
  );
}

function Sign({
  label,
  name,
  title,
  signature,
}: {
  label: string;
  name: string | null;
  title: string | null;
  signature?: string | null;
}) {
  return (
    <div className="w-1/2">
      <div>{label}</div>
      <div className="relative mt-[7mm] w-[62mm] text-center">
        {/* Laid over the space above the name, so signed or not the sheet is
            the same height and stays on one page. */}
        {signature ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={signature}
            alt={`ลายเซ็น ${name ?? ""}`}
            className="absolute bottom-full left-1/2 h-[13mm] w-[44mm] max-w-none -translate-x-1/2 object-contain object-bottom"
          />
        ) : null}
        <div>{name || " "}</div>
        <div>{title ? `(${title})` : " "}</div>
      </div>
    </div>
  );
}

/** ใบเสนอราคา on A4, laid out as the form Shell has always been sent,
 *  whoever the customer is. */
export function QuotationSheet({
  q,
  signatures,
  backHref,
}: {
  q: Quotation;
  signatures: { prepared: string | null; approved: string | null };
  backHref: string;
}) {
  const t = quoteTotals(q.lines, q.discount_pct, q.vat_pct);
  const cell = "border-x border-black px-[1.5mm] align-top";
  const off = `Special discount Plus ${q.discount_pct}%`;
  const sums: { label: string; value: number; strong?: boolean; shade?: boolean }[] = [
    { label: "Total", value: t.total },
    ...(q.discount_pct
      ? [
          { label: off, value: t.discount },
          { label: `Total after ${off}`, value: t.net, shade: true },
        ]
      : []),
    { label: `Vat ${q.vat_pct}%`, value: t.vat },
    { label: "Grand Total", value: t.grand, strong: true },
  ];

  return (
    <div data-allow-zoom className="report-frame mx-auto w-full max-w-[210mm] print:max-w-none">
      <PrintBar backHref={backHref} backLabel="กลับไปแก้ไข" />
      <PrintStyles />
      <div className="report-fit">
        <div
          className={cn(
            sarabun.className,
            "report-sheet mx-auto w-[194mm] px-[4mm] py-[3mm] text-[3.4mm] leading-[1.5] text-black print:w-full"
          )}
          style={{ backgroundColor: PAPER }}
        >
          {/* ---- letterhead ---- */}
          <div className="flex items-center gap-[2mm]">
            {/* eslint-disable-next-line @next/next/no-img-element -- printed at a fixed size */}
            <img src="/brand/uniwave-mark.png" alt="UNIWAVE SERVICES" className="h-[18mm] w-auto" />
            <div className="min-w-0 flex-1">
              <div className="text-right text-[4.6mm] font-bold leading-tight">{COMPANY.nameEn}</div>
              <div className="my-[1mm] h-[1.2mm] rounded-full bg-[#c5eaff]" />
              <div className="ml-auto w-fit text-[2.5mm] font-semibold leading-[1.35]">
                {COMPANY.letterhead.head.map((l) => (
                  <div key={l}>{l}</div>
                ))}
              </div>
            </div>
          </div>

          {/* ---- who it is to ---- */}
          <div className="mt-[4mm] flex gap-[4mm]">
            <div className="min-w-0 flex-1">
              <Row label="Company :" bold>
                {q.customer_name}
              </Row>
              <Row label="Attention :">{q.attention}</Row>
              <Row label="Tel :">{q.tel}</Row>
              <Row label="Mobile :">{q.mobile}</Row>
            </div>
            <div className="w-[66mm] shrink-0">
              <Row label="Quotation No. :" bold labelWidth="w-[27mm]">
                {q.quote_no}
              </Row>
              <Row label="Issue date :" labelWidth="w-[27mm]">
                {issued(q.issue_date)}
              </Row>
            </div>
          </div>
          <Row label="Address :">{q.address}</Row>
          <Row label="Subject :" bold>
            {q.subject}
          </Row>

          {/* ---- items ---- */}
          <table className="mt-[2mm] w-full table-fixed border-collapse border border-black">
            <colgroup>
              <col className="w-[10mm]" />
              <col />
              <col className="w-[19mm]" />
              <col className="w-[27mm]" />
              <col className="w-[29mm]" />
            </colgroup>
            <thead>
              <tr className="bg-[#d6dce5]">
                {["No.", "Description", "Quantity", "Unit price", "Amount (THB)"].map((h) => (
                  <th key={h} className="border border-black py-[0.8mm] font-semibold">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="tabular-nums">
              {q.lines.map((l, i) => (
                <tr key={i} className="break-inside-avoid">
                  <td className={cn(cell, "text-center")}>{i + 1}</td>
                  <td className={cn(cell, "break-words")}>
                    {l.code ? `(${l.code})` : ""}
                    {l.name}
                    {l.note ? <div className="underline">{l.note}</div> : null}
                  </td>
                  <td className={cn(cell, "text-right")}>{money(l.qty)}</td>
                  <td className={cn(cell, "text-right")}>{money(l.unit_price)}</td>
                  <td className={cn(cell, "text-right")}>{money(lineAmount(l))}</td>
                </tr>
              ))}
              {Array.from({ length: Math.max(0, MIN_ROWS - q.lines.length) }, (_, i) => (
                <tr key={`blank-${i}`}>
                  {[0, 1, 2, 3, 4].map((n) => (
                    <td key={n} className={cell}>
                      &nbsp;
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>

          {/* ---- the station, beside what it comes to ---- */}
          <div className="flex break-inside-avoid items-start gap-[4mm]">
            <div className="min-w-0 flex-1 pt-[3mm]">
              <Row label="Service Station :">{q.station_name}</Row>
              <Row label="Location Code TH :">{q.location_code}</Row>
              <Row label="W/O Ref. :">{q.wo_ref}</Row>
              <Row label="W/O No. :">{q.wo_no}</Row>
              <Row label="Description :">{q.description}</Row>
            </div>
            {/* As wide as the last three columns, so its rules meet theirs. */}
            <table className="w-[75mm] shrink-0 border-collapse border border-t-0 border-black tabular-nums">
              <tbody>
                {sums.map((s) => (
                  <tr key={s.label} className={s.shade ? "bg-[#d6dce5]" : undefined}>
                    <td className="border border-black whitespace-nowrap px-[1mm] py-[0.4mm] text-[2.5mm]">{s.label}</td>
                    <td
                      className={cn(
                        "w-[29mm] border border-black px-[1.5mm] py-[0.4mm] text-right",
                        s.strong && "font-bold"
                      )}
                    >
                      {money(s.value)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="break-inside-avoid">
            <div className="mt-[4mm] flex gap-[4mm]">
              <div className="min-w-0 flex-1">
                <div className="underline">Terms &amp; Condition</div>
                <Row label="Price :">THB</Row>
                <Row label="Delivery :">{q.delivery}</Row>
                <Row label="Payment :">{q.payment}</Row>
                <Row label="Valid Until :">{q.valid_until}</Row>
              </div>
              <div className="w-[82mm] shrink-0 pt-[5mm]">
                <Row label="Sale Contact :" labelWidth="w-[25mm]">
                  {q.sale_contact}
                </Row>
                <Row label="Phone No. :" labelWidth="w-[25mm]">
                  {q.sale_phone}
                </Row>
                <Row label="Email :" labelWidth="w-[25mm]">
                  {q.sale_email}
                </Row>
              </div>
            </div>

            <div className="mt-[8mm] flex">
              <Sign label="Prepared by:" name={q.prepared_by} title={q.prepared_title} signature={signatures.prepared} />
              <Sign label="Approved by:" name={q.approved_by} title={q.approved_title} signature={signatures.approved} />
            </div>

            <div className="mt-[14mm] border-t border-black pt-[1mm] text-[2.8mm]">
              <span className="mr-[5mm] font-bold">{COMPANY.nameEn}.</span>
              {COMPANY.letterhead.foot}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
