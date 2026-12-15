"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { Box, FolderKanban, MapPin, Search, Wrench } from "lucide-react";
import type { Equipment } from "@/lib/database.types";
import { PageHeader } from "@/components/app/page-header";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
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
import { warrantyEnd, warrantyState } from "@/lib/warranty";
import { assetStatusMeta } from "@/lib/asset-status";
import { assetCode } from "@/lib/asset";
import { fmtDate } from "@/lib/format";

type Option = { id: string; name: string };

/**
 * Only the columns this list renders. Naming them keeps the page query from
 * selecting "*", which on 5,877 assets meant shipping 5.4 MB to the browser —
 * most of it the imported `notes`, which nothing here shows.
 */
export type AssetRow = Pick<
  Equipment,
  | "id" | "code" | "asset_tag" | "site_id" | "group_id" | "name" | "asset_type"
  | "category" | "status" | "brand" | "model" | "serial_number" | "project_number"
  | "warranty_months" | "warranty_start" | "install_date"
>;

const assetId = (eq: AssetRow) =>
  (eq.asset_type === "project" ? eq.project_number : eq.serial_number) || "—";

export function AssetsView({
  equipment,
  sites,
  groups,
  inServiceIds,
}: {
  equipment: AssetRow[];
  sites: Option[];
  groups: Option[];
  /** Assets that appear on an unfinished work order (shown as "มีงานค้าง"). */
  inServiceIds: string[];
}) {
  const [query, setQuery] = useState("");
  const inService = useMemo(() => new Set(inServiceIds), [inServiceIds]);

  const siteName = useMemo(() => {
    const m = new Map(sites.map((s) => [s.id, s.name]));
    return (id: string | null) => (id ? m.get(id) : undefined);
  }, [sites]);
  const groupName = useMemo(() => {
    const m = new Map(groups.map((g) => [g.id, g.name]));
    return (id: string | null) => (id ? m.get(id) : undefined);
  }, [groups]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return equipment;
    return equipment.filter(
      (eq) =>
        eq.name.toLowerCase().includes(q) ||
        assetCode(eq.code).toLowerCase().includes(q) ||
        (eq.asset_tag || "").toLowerCase().includes(q) ||
        (eq.serial_number || "").toLowerCase().includes(q) ||
        (eq.project_number || "").toLowerCase().includes(q) ||
        (eq.brand || "").toLowerCase().includes(q) ||
        (eq.model || "").toLowerCase().includes(q) ||
        (siteName(eq.site_id) || "").toLowerCase().includes(q)
    );
  }, [equipment, query, siteName]);

  const columns = useMemo<ColumnDef<AssetRow>[]>(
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
        key: "asset_tag",
        header: "เลขครุภัณฑ์",
        sortAccessor: (eq) => eq.asset_tag,
        filter: { kind: "text", accessor: (eq) => eq.asset_tag },
      },
      {
        key: "status",
        header: "สถานะเครื่อง",
        sortAccessor: (eq) => assetStatusMeta(eq.status).label,
        filter: {
          kind: "select",
          accessor: (eq) => assetStatusMeta(eq.status).label,
        },
      },
      {
        key: "site",
        header: "ไซต์",
        sortAccessor: (eq) => siteName(eq.site_id) ?? null,
        filter: { kind: "select", accessor: (eq) => siteName(eq.site_id) ?? null },
      },
      {
        key: "group",
        header: "กลุ่ม",
        sortAccessor: (eq) => groupName(eq.group_id) ?? null,
        filter: { kind: "select", accessor: (eq) => groupName(eq.group_id) ?? null },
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
        sortAccessor: (eq) => eq.install_date,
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
    ],
    [siteName, groupName]
  );
  const table = useDataTable(filtered, columns, {
    initialSort: { key: "code", dir: "asc" },
  });

  return (
    <div>
      <PageHeader
        title="Asset"
        subtitle="เครื่อง/อุปกรณ์ทั้งหมด — กดที่รายการเพื่อดูประวัติ Lifetime"
      />

      {/* What the list measures itself against: cards while it is narrow or
          under a thumb, the table otherwise. */}
      <div className="@container">
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <div className="relative w-full sm:min-w-[11rem] sm:max-w-xs sm:flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="ค้นหา Asset / รหัส / Serial / ไซต์…"
              aria-label="ค้นหา Asset"
              enterKeyHint="search"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              className="pl-9"
            />
          </div>
          {equipment.length ? <DataTableSortSelect table={table} /> : null}
          <DataTableFilterToggle table={table} />
        </div>

        {equipment.length === 0 ? (
          <EmptyState
            icon={Box}
            title="ยังไม่มี Asset"
            description="เพิ่ม Asset ได้จากหน้าไซต์งานของลูกค้า"
          />
        ) : (
          <>
            <DataTableCardFilters table={table} sourceRows={equipment} />
            <div className={listCardsClass}>
              {table.rows.map((eq) => {
                const wEnd = warrantyEnd(eq.warranty_start, eq.warranty_months);
                const wState = warrantyState(wEnd);
                const status = assetStatusMeta(eq.status);
                const makeModel = [eq.brand, eq.model].filter(Boolean).join(" ");
                const where = [siteName(eq.site_id), groupName(eq.group_id)]
                  .filter(Boolean)
                  .join(" · ");
                const TypeIcon = eq.asset_type === "project" ? FolderKanban : Box;
                return (
                  <ListCard
                    key={eq.id}
                    href={`/assets/${eq.id}`}
                    leading={<TypeIcon className="h-4 w-4 text-muted-foreground" />}
                    // The number on the machine's own sticker rides with the
                    // code: on site that is what is read off the casing.
                    code={
                      eq.asset_tag
                        ? `${assetCode(eq.code)} · ครุภัณฑ์ ${eq.asset_tag}`
                        : assetCode(eq.code)
                    }
                    title={eq.name}
                    badges={
                      <>
                        <Badge tone={status.tone}>{status.label}</Badge>
                        {inService.has(eq.id) ? (
                          <Badge tone="primary">
                            <Wrench className="h-3 w-3" /> มีงานค้าง
                          </Badge>
                        ) : null}
                        {wState !== "none" ? (
                          <Badge tone={wState === "active" ? "success" : "danger"}>
                            {wState === "active" ? "ในประกันถึง " : "หมดประกัน "}
                            {wEnd ? fmtDate(wEnd) : ""}
                          </Badge>
                        ) : null}
                      </>
                    }
                    meta={
                      <>
                        {makeModel ? <span className="truncate">{makeModel}</span> : null}
                        {where ? (
                          <span className="flex min-w-0 items-center gap-1">
                            <MapPin className="h-3.5 w-3.5 shrink-0" />
                            <span className="truncate">{where}</span>
                          </span>
                        ) : null}
                        {assetId(eq) !== "—" ? (
                          <span className="truncate">
                            {eq.asset_type === "project" ? "เลขโครงการ " : "Serial "}
                            <span className="font-mono">{assetId(eq)}</span>
                          </span>
                        ) : null}
                        {eq.install_date ? (
                          <span className="whitespace-nowrap">
                            ส่งมอบวันแรก {fmtDate(eq.install_date)}
                          </span>
                        ) : null}
                      </>
                    }
                  />
                );
              })}
              <DataTableCardsFooter table={table} />
            </div>

            <DataTableFrame
              table={table}
              className={listTableClass}
              tableClassName="min-w-[58rem]"
            >
              <DataTableHead table={table} sourceRows={equipment} />
              <tbody>
                {table.rows.map((eq) => {
                  const wEnd = warrantyEnd(eq.warranty_start, eq.warranty_months);
                  const wState = warrantyState(wEnd);
                  return (
                    <tr
                      key={eq.id}
                      className="group border-b border-border last:border-0 hover:bg-muted/30"
                    >
                      {/* A wide tablet gets this table too. Under a thumb each
                          link takes its cell's padding as well — the padding
                          and the margin that undoes it leave the row as it
                          is — so the target is the row's height, not a line. */}
                      <td className="whitespace-nowrap px-4 py-3 font-mono text-xs text-muted-foreground">
                        <Link
                          href={`/assets/${eq.id}`}
                          className="inline-block rounded-sm hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:-my-3.5 pointer-coarse:py-3.5"
                        >
                          {assetCode(eq.code)}
                        </Link>
                      </td>
                      <td className="px-4 py-3">
                        <Link
                          href={`/assets/${eq.id}`}
                          className="group/name block min-w-[10rem] rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:-my-3 pointer-coarse:py-3"
                        >
                          <div className="flex items-start gap-2">
                            {eq.asset_type === "project" ? (
                              <FolderKanban className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
                            ) : (
                              <Box className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
                            )}
                            <span className="min-w-0 break-words font-medium group-hover/name:text-primary">
                              {eq.name}
                            </span>
                          </div>
                          {eq.brand || eq.model ? (
                            <div className="break-words pl-6 text-xs text-muted-foreground">
                              {[eq.brand, eq.model].filter(Boolean).join(" ")}
                            </div>
                          ) : null}
                        </Link>
                      </td>
                      <td className="break-words px-4 py-3 font-mono text-xs text-muted-foreground">
                        {eq.asset_tag || "—"}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap items-center gap-1">
                          <Badge tone={assetStatusMeta(eq.status).tone}>
                            {assetStatusMeta(eq.status).label}
                          </Badge>
                          {inService.has(eq.id) ? (
                            <Badge tone="primary" title="มีใบสั่งงานที่ยังไม่เสร็จ">
                              <Wrench className="h-3 w-3" /> มีงานค้าง
                            </Badge>
                          ) : null}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-muted-foreground">
                        {eq.site_id ? (
                          <Link
                            href={`/sites/${eq.site_id}`}
                            className="inline-block rounded-sm hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:-my-3 pointer-coarse:py-3"
                          >
                            {siteName(eq.site_id) || "—"}
                          </Link>
                        ) : (
                          "—"
                        )}
                      </td>
                      <td className="px-4 py-3 text-muted-foreground">
                        {groupName(eq.group_id) || "—"}
                      </td>
                      <td className="break-words px-4 py-3 font-mono text-xs text-muted-foreground">
                        {assetId(eq)}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-xs text-muted-foreground">
                        {eq.install_date ? fmtDate(eq.install_date) : "—"}
                      </td>
                      <td className="px-4 py-3">
                        {wState === "none" ? (
                          <span className="text-xs text-muted-foreground">—</span>
                        ) : (
                          <Badge tone={wState === "active" ? "success" : "danger"}>
                            {wState === "active" ? "ในประกันถึง " : "หมดประกัน "}
                            {wEnd ? fmtDate(wEnd) : ""}
                          </Badge>
                        )}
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
    </div>
  );
}
