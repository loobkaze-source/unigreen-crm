import Link from "next/link";
import { notFound } from "next/navigation";
import {
  ArrowLeft,
  Box,
  CalendarCheck,
  FolderKanban,
  Layers,
  MapPin,
  ShieldCheck,
  ShieldX,
  Truck,
  Wrench,
  Cog,
} from "lucide-react";
import { row, rows } from "@/lib/data";
import { loadAudit } from "@/lib/audit";
import { ChangeLog } from "@/components/app/change-log";
import type { Equipment, WorkOrder } from "@/lib/database.types";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { warrantyEnd, warrantyState } from "@/lib/warranty";
import { assetCode } from "@/lib/asset";
import { bangkokDay, fmtDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import { statusMeta, typeLabel, woCode, jobClassesShort } from "../../work-orders/constants";
import { AssetStatusControl } from "./status-control";
import { requireFullAccess } from "@/lib/page-access";

const CATEGORIES: Record<string, string> = {
  solar_panel: "แผงโซลาร์",
  inverter: "อินเวอร์เตอร์",
  ev_charger: "เครื่องชาร์จ EV",
  battery: "แบตเตอรี่",
  meter: "มิเตอร์",
  other: "อื่นๆ",
};

type PartRow = {
  id: string;
  work_order_id: string;
  name: string;
  qty: number;
  created_at: string;
};

export default async function AssetLifetimePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const { supabase, org, isAdmin, appRoles } = await requireFullAccess();
  const canOverride = isAdmin || appRoles.includes("Dispatcher");

  const eq = row<Equipment>(
    await supabase
      .from("equipment")
      .select("*")
      .eq("id", id)
      .eq("org_id", org.id)
      .maybeSingle()
  );
  if (!eq) notFound();

  const [siteRes, groupRes, directWoRes, linkRes, partsRes] = await Promise.all([
    eq.site_id
      ? supabase.from("sites").select("id, name").eq("id", eq.site_id).maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    eq.group_id
      ? supabase.from("asset_groups").select("name").eq("id", eq.group_id).maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    supabase.from("work_orders").select("*").eq("org_id", org.id).eq("asset_id", id),
    // The M2M-linked jobs ride along embedded — no dependent second query.
    supabase
      .from("work_order_assets")
      .select("work_orders(*)")
      .eq("org_id", org.id)
      .eq("equipment_id", id),
    supabase
      .from("work_order_parts")
      .select("id, work_order_id, name, qty, created_at")
      .eq("org_id", org.id)
      .eq("equipment_id", id)
      .order("created_at", { ascending: true }),
  ]);

  const site = siteRes.data as { id: string; name: string } | null;
  const groupNm = (groupRes.data as { name: string } | null)?.name;
  const parts = rows<PartRow>(partsRes as never);

  // Work orders touching this asset: direct asset_id + M2M links, deduped.
  const directWos = rows<WorkOrder>(directWoRes as never);
  const linkedWos = rows<{ work_orders: WorkOrder | null }>(linkRes as never)
    .map((r) => r.work_orders)
    .filter(
      (w): w is WorkOrder =>
        Boolean(w) && !directWos.some((d) => d.id === w!.id)
    );
  const workOrders = [...directWos, ...linkedWos].sort((a, b) =>
    (a.scheduled_start || a.created_at).localeCompare(b.scheduled_start || b.created_at)
  );

  const repairs = workOrders.filter(
    (w) => w.job_classes.includes("CM") || w.type === "repair"
  );
  const partsByWo = new Map<string, PartRow[]>();
  for (const p of parts) {
    (partsByWo.get(p.work_order_id) ?? partsByWo.set(p.work_order_id, []).get(p.work_order_id)!).push(p);
  }
  const partRounds = partsByWo.size;
  const partPieces = parts.reduce((s, p) => s + Number(p.qty || 0), 0);

  const wEnd = warrantyEnd(eq.warranty_start, eq.warranty_months);
  const wState = warrantyState(wEnd);

  // Lifetime timeline, oldest first.
  type Ev = {
    key: string;
    date: string | null;
    icon: React.ComponentType<{ className?: string }>;
    tone: string;
    title: string;
    detail?: React.ReactNode;
    future?: boolean;
    /** Where the event opens: a work order's own page. */
    href?: string;
  };
  const events: Ev[] = [];
  if (eq.install_date)
    events.push({
      key: "deliver",
      date: eq.install_date,
      icon: Truck,
      tone: "bg-sky-100 text-sky-700 dark:bg-sky-950/60 dark:text-sky-400",
      title: "ส่งมอบวันแรก",
    });
  if (eq.warranty_start)
    events.push({
      key: "wstart",
      date: eq.warranty_start,
      icon: ShieldCheck,
      tone: "bg-green-100 text-green-700 dark:bg-green-950/60 dark:text-green-400",
      title: `เริ่มรับประกัน (${eq.warranty_months ?? "—"} เดือน)`,
    });
  for (const w of workOrders) {
    const meta = statusMeta(w.status);
    const woParts = partsByWo.get(w.id) ?? [];
    events.push({
      key: w.id,
      href: `/work-orders/${w.id}`,
      date: bangkokDay(w.scheduled_start || w.created_at),
      icon: Wrench,
      tone:
        w.job_classes.includes("CM") || w.type === "repair"
          ? "bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-400"
          : "bg-accent text-accent-foreground",
      title: `${woCode(w)} · ${w.title}`,
      detail: (
        <span className="flex flex-wrap items-center gap-1.5">
          <span>{typeLabel(w.type)}</span>
          {w.job_classes.length ? <span>· {jobClassesShort(w.job_classes)}</span> : null}
          <Badge tone={meta.tone}>{meta.label}</Badge>
          {woParts.length ? (
            <span className="text-muted-foreground">
              · เปลี่ยนอะไหล่: {woParts.map((p) => `${p.name} ×${Number(p.qty)}`).join(", ")}
            </span>
          ) : null}
        </span>
      ),
    });
  }
  if (wEnd) {
    const end = wEnd.toISOString().slice(0, 10);
    events.push({
      key: "wend",
      date: end,
      icon: ShieldX,
      tone:
        wState === "expired"
          ? "bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-400"
          : "bg-muted text-muted-foreground",
      title: wState === "expired" ? "หมดประกันแล้ว" : "วันหมดประกัน",
      future: wState !== "expired",
    });
  }
  events.sort((a, b) => (a.date || "").localeCompare(b.date || ""));

  const stats = [
    { label: "เริ่มส่งมอบ", value: eq.install_date ? fmtDate(eq.install_date) : "—", icon: Truck },
    { label: "เริ่มรับประกัน", value: eq.warranty_start ? fmtDate(eq.warranty_start) : "—", icon: ShieldCheck },
    {
      label: wState === "expired" ? "หมดประกันแล้ว" : "หมดประกัน",
      value: wEnd ? fmtDate(wEnd) : "—",
      icon: ShieldX,
      tone:
        wState === "expired"
          ? "text-red-600 dark:text-red-400"
          : wState === "active"
            ? "text-green-700 dark:text-green-400"
            : undefined,
    },
    { label: "ซ่อมไปแล้ว", value: `${repairs.length} ครั้ง`, icon: Wrench },
    { label: "เปลี่ยนอะไหล่", value: `${partRounds} รอบ (${partPieces} ชิ้น)`, icon: Cog },
  ];

  const history = await loadAudit(supabase, org.id, { table: "equipment", rowId: id, limit: 100 });

  return (
    <div>
      {/* A bordered button, not a line of muted text: on a phone or a tablet
          this is the only way back to the list. */}
      <Link
        href="/assets"
        className="mb-4 inline-flex min-h-(--control-h) items-center gap-2 rounded-lg border border-border bg-card px-4 py-2.5 text-sm font-semibold shadow-sm transition-colors hover:border-primary hover:text-primary active:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <ArrowLeft className="h-4.5 w-4.5" /> กลับไปหน้า Asset
      </Link>

      <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xl font-bold tracking-tight">
            <span className="flex min-w-0 items-start gap-2">
              {eq.asset_type === "project" ? (
                <FolderKanban className="mt-1 h-5 w-5 shrink-0 text-muted-foreground" />
              ) : (
                <Box className="mt-1 h-5 w-5 shrink-0 text-muted-foreground" />
              )}
              <span className="min-w-0 break-words">{eq.name}</span>
            </span>
            <span className="whitespace-nowrap font-mono text-sm font-normal text-muted-foreground">
              {assetCode(eq.code)}
            </span>
          </h1>
          <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
            <span className="min-w-0 break-words">
              {eq.asset_type === "project" ? "โครงการ" : CATEGORIES[eq.category] ?? eq.category}
              {[eq.brand, eq.model].filter(Boolean).length
                ? ` · ${[eq.brand, eq.model].filter(Boolean).join(" ")}`
                : ""}
            </span>
            {(eq.asset_type === "project" ? eq.project_number : eq.serial_number) ? (
              <span className="min-w-0 font-mono text-xs [overflow-wrap:anywhere]">
                {eq.asset_type === "project" ? eq.project_number : eq.serial_number}
              </span>
            ) : null}
            {eq.asset_tag ? (
              <span className="min-w-0 font-mono text-xs [overflow-wrap:anywhere]">
                ครุภัณฑ์ {eq.asset_tag}
              </span>
            ) : null}
            {site ? (
              // Blue, because a touch screen has no hover to say it is a link;
              // the padding and the margin that undoes it give it a thumb-sized
              // target without moving the row.
              <Link
                href={`/sites/${site.id}`}
                className="-my-2 inline-flex min-w-0 items-center gap-1 rounded-sm py-2 font-medium text-primary hover:underline active:opacity-70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:-my-3 pointer-coarse:py-3"
              >
                <MapPin className="h-3.5 w-3.5 shrink-0" />
                <span className="min-w-0 break-words">{site.name}</span>
              </Link>
            ) : null}
            {groupNm ? (
              <span className="inline-flex min-w-0 items-center gap-1">
                <Layers className="h-3.5 w-3.5 shrink-0" />
                <span className="min-w-0 break-words">{groupNm}</span>
              </span>
            ) : null}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <AssetStatusControl
            equipmentId={eq.id}
            status={eq.status}
            canOverride={canOverride}
            canRetire={isAdmin}
          />
          {wState !== "none" ? (
            <Badge tone={wState === "active" ? "success" : "danger"}>
              {wState === "active" ? "ในประกันถึง " : "หมดประกัน "}
              {wEnd ? fmtDate(wEnd) : ""}
            </Badge>
          ) : null}
        </div>
      </div>

      {/* Lifetime stats */}
      {/* Two to a row on a phone, where five stacked tiles would be a screen
          of their own; five across only where each still has room for a date. */}
      <div className="grid grid-cols-2 gap-2.5 sm:gap-3 md:grid-cols-3 xl:grid-cols-5">
        {stats.map((s) => (
          // The odd tile out takes the whole last row of a two-column grid.
          <Card key={s.label} className="min-w-0 max-md:last:col-span-2">
            <CardContent className="flex items-center gap-2.5 p-3 sm:gap-3 sm:p-4">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-accent text-accent-foreground">
                <s.icon className="h-4.5 w-4.5" />
              </span>
              <div className="min-w-0">
                <div className="text-xs text-muted-foreground">{s.label}</div>
                <div className={cn("break-words text-sm font-semibold", s.tone)}>{s.value}</div>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* Timeline */}
        <Card className="min-w-0 lg:col-span-2">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <CalendarCheck className="h-4 w-4 shrink-0 text-primary" /> Lifetime Timeline
            </CardTitle>
          </CardHeader>
          <CardContent>
            {events.length === 0 ? (
              <p className="py-6 text-center text-sm text-muted-foreground">
                ยังไม่มีประวัติ — กำหนดวันส่งมอบ/ประกันได้ที่หน้าไซต์ หรือสร้างใบสั่งงานที่เลือก Asset นี้
              </p>
            ) : (
              <ol className="relative ml-3 space-y-5 border-l border-border pl-6">
                {events.map((ev) => {
                  const body = (
                    <>
                      <span className="block whitespace-nowrap text-xs text-muted-foreground">
                        {ev.date ? fmtDate(ev.date) : "—"}
                        {ev.future ? " (อนาคต)" : ""}
                      </span>
                      <span
                        className={cn(
                          "block break-words text-sm font-medium",
                          ev.href && "group-hover/ev:text-primary"
                        )}
                      >
                        {ev.title}
                      </span>
                      {ev.detail ? (
                        <span className="mt-0.5 block text-xs text-muted-foreground">
                          {ev.detail}
                        </span>
                      ) : null}
                    </>
                  );
                  return (
                    <li key={ev.key} className={cn("relative", ev.future && "opacity-60")}>
                      <span
                        className={cn(
                          "absolute -left-[35px] flex h-7 w-7 items-center justify-center rounded-full",
                          ev.tone
                        )}
                      >
                        <ev.icon className="h-3.5 w-3.5" />
                      </span>
                      {ev.href ? (
                        // The whole entry opens the job: its title alone is
                        // one line of text, too thin a target for a thumb.
                        <Link
                          href={ev.href}
                          className="group/ev -mx-2 -my-1.5 block rounded-md px-2 py-1.5 transition-colors hover:bg-muted active:bg-muted/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          {body}
                        </Link>
                      ) : (
                        body
                      )}
                    </li>
                  );
                })}
              </ol>
            )}
          </CardContent>
        </Card>

        {/* Parts replaced */}
        <Card className="min-w-0">
          <CardHeader>
            <CardTitle className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <Cog className="h-4 w-4 shrink-0 text-primary" /> อะไหล่ที่เปลี่ยน
              <span className="whitespace-nowrap text-sm font-normal text-muted-foreground">
                ({partRounds} รอบ · {partPieces} ชิ้น)
              </span>
            </CardTitle>
          </CardHeader>
          <CardContent>
            {parts.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                ยังไม่มี — บันทึกได้ในหน้าใบสั่งงาน (ส่วน &quot;อะไหล่ที่เปลี่ยน&quot;)
              </p>
            ) : (
              <ul className="-my-1.5 text-sm">
                {parts.map((p) => {
                  const wo = workOrders.find((w) => w.id === p.work_order_id);
                  const rowClass = "-mx-2 flex items-start justify-between gap-2 rounded-md px-2 py-1.5";
                  const body = (
                    <>
                      <span className="block min-w-0">
                        <span className="block break-words font-medium">
                          {p.name} <span className="text-muted-foreground">×{Number(p.qty)}</span>
                        </span>
                        {wo ? (
                          <span className="block truncate text-xs text-muted-foreground group-hover/part:text-primary">
                            {woCode(wo)} · {wo.title}
                          </span>
                        ) : null}
                      </span>
                      <span className="whitespace-nowrap text-xs text-muted-foreground">
                        {fmtDate(p.created_at)}
                      </span>
                    </>
                  );
                  return (
                    <li key={p.id}>
                      {wo ? (
                        // The whole row opens the job the part was fitted on.
                        <Link
                          href={`/work-orders/${wo.id}`}
                          className={cn(
                            rowClass,
                            "group/part transition-colors hover:bg-muted active:bg-muted/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          )}
                        >
                          {body}
                        </Link>
                      ) : (
                        <div className={rowClass}>{body}</div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>

      <div className="mt-6">
        <ChangeLog entries={history} />
      </div>
    </div>
  );
}
