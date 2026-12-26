import Link from "next/link";
import { FileText, Plus, Printer } from "lucide-react";
import type { Quotation } from "@/lib/database.types";
import { fmtDate } from "@/lib/format";
import { quoteTotals } from "@/lib/quotation";
import { cn, formatPrice } from "@/lib/utils";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { LinkPending } from "@/components/ui/link-pending";

const action =
  "inline-flex min-h-(--control-h) items-center gap-1.5 rounded-md px-3 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

/** ใบเสนอราคา on the case it is for. */
export function QuotationsCard({
  caseId,
  quotations,
  canEdit,
  chargeable,
  due,
}: {
  caseId: string;
  quotations: Pick<
    Quotation,
    "id" | "quote_no" | "issue_date" | "lines" | "discount_pct" | "vat_pct"
  >[];
  canEdit: boolean;
  /** A job on the case is marked มีค่าซ่อม: the card stands out until it has a quotation. */
  chargeable: boolean;
  /** The case is at ทำใบเสนอราคา or วางบิล: say so when there is none yet. */
  due: boolean;
}) {
  const base = `/cases/${caseId}/quotations`;
  const missing = chargeable && quotations.length === 0;
  return (
    <Card
      className={cn(
        "min-w-0 lg:col-span-2",
        missing &&
          "border-amber-400 bg-amber-50 ring-1 ring-amber-400 dark:border-amber-500/70 dark:bg-amber-950/40 dark:ring-amber-500/70"
      )}
    >
      <CardHeader className="flex-row items-center justify-between gap-2">
        <CardTitle className="flex items-center gap-2">
          <FileText
            className={cn("h-4 w-4 shrink-0", missing && "text-amber-700 dark:text-amber-400")}
          /> ใบเสนอราคา ({quotations.length})
        </CardTitle>
        {canEdit ? (
          <Link
            href={`${base}/new`}
            className={cn(action, "bg-primary text-primary-foreground hover:opacity-90")}
          >
            <LinkPending>
              <Plus className="h-4 w-4" />
            </LinkPending>
            สร้างใบเสนอราคา
          </Link>
        ) : null}
      </CardHeader>
      <CardContent>
        {quotations.length === 0 ? (
          <p className={cn(
              "py-4 text-center text-sm",
              missing ? "font-medium text-amber-800 dark:text-amber-300" : "text-muted-foreground"
            )}>
            {due
              ? "ยังไม่มีใบเสนอราคา — ต้องทำก่อนจึงจะวางบิลได้"
              : missing
                ? "เคสนี้มีค่าซ่อม แต่ยังไม่มีใบเสนอราคา"
                : "ยังไม่มีใบเสนอราคา"}
          </p>
        ) : (
          <div className="divide-y divide-border">
            {quotations.map((q) => (
              <div key={q.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-sm">
                <Link
                  href={canEdit ? `${base}/${q.id}` : `${base}/${q.id}/print`}
                  className="font-mono font-medium text-primary hover:underline"
                >
                  {q.quote_no}
                </Link>
                <span className="text-muted-foreground">{fmtDate(q.issue_date)}</span>
                <span className="ml-auto font-medium tabular-nums">
                  {formatPrice(quoteTotals(q.lines, q.discount_pct, q.vat_pct).grand)}
                </span>
                <Link href={`${base}/${q.id}/print`} className={cn(action, "text-primary hover:bg-muted")}>
                  <LinkPending>
                    <Printer className="h-4 w-4" />
                  </LinkPending>
                  ดู / พิมพ์
                </Link>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
