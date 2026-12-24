import Link from "next/link";
import { redirect } from "next/navigation";
import { isPast } from "date-fns";
import {
  ArrowUpRight,
  Building2,
  CircleDollarSign,
  Trophy,
  UserPlus,
  Users,
} from "lucide-react";
import { row, rows } from "@/lib/data";
import { fmtDate } from "@/lib/format";
import { PageHeader } from "@/components/app/page-header";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { cn, formatCurrency } from "@/lib/utils";
import { departmentLabel } from "@/lib/departments";
import { canUseDeals } from "@/lib/roles";
import { requireFullAccess } from "@/lib/page-access";

/**
 * Hidden for now: the menu no longer lists it, and anyone sent here (after
 * signing in, from "/", from a page they may not open) lands on the Service
 * Board instead. Set it to false to bring the dashboard back.
 */
const DASHBOARD_HIDDEN = true;

/**
 * The "see all" link in a card's heading. The negative margin lets the target
 * be a full control tall while the heading stays close to its title's height.
 */
const HEADER_LINK =
  "-my-2 inline-flex min-h-(--control-h) shrink-0 items-center gap-1 whitespace-nowrap rounded-md text-sm font-medium text-primary hover:underline active:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

export default async function DashboardPage() {
  if (DASHBOARD_HIDDEN) redirect("/service-board");
  const { supabase, org, profile, email, isAdmin, appRoles } = await requireFullAccess();
  // Pipeline figures and links to the deals board are for Sales only.
  const showPipeline = canUseDeals(isAdmin, appRoles);

  const [stagesRes, dashStatsRes, contactsRes, upcomingRes] = await Promise.all([
    supabase
      .from("stages")
      .select("*")
      .eq("org_id", org.id)
      .order("position", { ascending: true }),
    // Per-stage deal count/value + open-lead count, aggregated in SQL
    // (migration 0022) instead of pulling every deal/lead row.
    supabase.rpc("dashboard_stats", { p_org: org.id }),
    supabase
      .from("contacts")
      .select("*", { count: "exact", head: true })
      .eq("org_id", org.id),
    supabase
      .from("activities")
      .select("id, subject, due_date, end_date, type")
      .eq("org_id", org.id)
      .eq("done", false)
      .not("due_date", "is", null)
      .order("due_date", { ascending: true })
      .limit(6),
  ]);

  const stageList = rows(stagesRes);
  const upcoming = rows(upcomingRes);
  const contactsCount = contactsRes.count ?? 0;
  const agg = (row(dashStatsRes) as {
    per_stage: { stage_id: string; count: number; value: number }[];
    open_leads: number;
  } | null) ?? { per_stage: [], open_leads: 0 };
  const byStage = new Map(agg.per_stage.map((s) => [s.stage_id, s]));
  const totalDeals = agg.per_stage.reduce((s, x) => s + x.count, 0);

  const pipelineValue = stageList
    .filter((s) => !s.is_won && !s.is_lost)
    .reduce((sum, s) => sum + (byStage.get(s.id)?.value ?? 0), 0);
  const wonValue = stageList
    .filter((s) => s.is_won)
    .reduce((sum, s) => sum + (byStage.get(s.id)?.value ?? 0), 0);
  const openLeads = agg.open_leads;

  // Pipeline-by-stage breakdown (exclude lost for clarity). Stages are now
  // per board — only show boards that actually have deals, and prefix the
  // stage name with the board when more than one board is in play (avoids
  // ambiguous duplicate "Open" / "Won" rows).
  const dealBoards = new Set(
    stageList
      .filter((s) => (byStage.get(s.id)?.count ?? 0) > 0)
      .map((s) => s.board_key)
  );
  const multiBoard = dealBoards.size > 1;
  const breakdown = stageList
    .filter((s) => !s.is_lost && dealBoards.has(s.board_key))
    .map((s) => ({
      id: s.id,
      name: multiBoard ? `${departmentLabel(s.board_key)} · ${s.name}` : s.name,
      is_won: s.is_won,
      count: byStage.get(s.id)?.count ?? 0,
      value: byStage.get(s.id)?.value ?? 0,
    }));
  const maxValue = Math.max(1, ...breakdown.map((b) => b.value));

  const greetingName = profile?.full_name?.split(" ")[0] || email?.split("@")[0] || "คุณ";

  const allStats = [
    {
      label: "ไปป์ไลน์ที่เปิดอยู่",
      value: formatCurrency(pipelineValue),
      icon: CircleDollarSign,
      href: "/deals",
      tone: "text-primary bg-accent",
    },
    {
      label: "รายได้ที่ปิดได้",
      value: formatCurrency(wonValue),
      icon: Trophy,
      href: "/deals",
      tone: "text-green-700 bg-green-100 dark:bg-green-950/60 dark:text-green-400",
    },
    {
      label: "ลูกค้ามุ่งหวังที่เปิดอยู่",
      value: String(openLeads),
      icon: UserPlus,
      href: "/leads",
      tone: "text-amber-700 bg-amber-100 dark:bg-amber-950/60 dark:text-amber-400",
    },
    {
      label: "ผู้ติดต่อ",
      value: String(contactsCount ?? 0),
      icon: Users,
      href: "/contacts",
      tone: "text-sky-700 bg-sky-100 dark:bg-sky-950/60 dark:text-sky-400",
    },
  ];
  const stats = showPipeline ? allStats : allStats.filter((s) => s.href !== "/deals");

  return (
    <div>
      <PageHeader
        title={`ยินดีต้อนรับกลับมา, ${greetingName} 👋`}
        subtitle={`นี่คือภาพรวมของ ${org.name}`}
      />

      {/* Stat cards. Four across only on the widest screens: beside the
          sidebar a quarter of the page is too little room for an eight-figure
          amount next to its icon. */}
      <div
        className={cn(
          "grid grid-cols-1 gap-4 sm:grid-cols-2",
          showPipeline && "2xl:grid-cols-4"
        )}
      >
        {stats.map((s) => (
          <Link
            key={s.label}
            href={s.href}
            className="rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Card className="transition-[box-shadow,background-color] hover:shadow-md active:bg-muted">
              <CardContent className="flex items-center justify-between gap-3 p-(--card-pad)">
                <div className="min-w-0">
                  <div className="text-sm text-muted-foreground">{s.label}</div>
                  <div className="mt-1 truncate text-2xl font-bold tracking-tight">
                    {s.value}
                  </div>
                </div>
                <span
                  className={cn(
                    "flex h-11 w-11 shrink-0 items-center justify-center rounded-lg",
                    s.tone
                  )}
                >
                  <s.icon className="h-5 w-5" />
                </span>
              </CardContent>
            </Card>
          </Link>
        ))}
      </div>

      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* Pipeline breakdown */}
        {showPipeline ? (
          <Card className="min-w-0 lg:col-span-2">
            <CardHeader className="flex-row items-center justify-between gap-3">
              <CardTitle>ไปป์ไลน์ตามขั้นตอน</CardTitle>
              <Link href="/deals" className={HEADER_LINK}>
                ดูกระดาน <ArrowUpRight className="h-4 w-4" />
              </Link>
            </CardHeader>
            <CardContent>
              {breakdown.length === 0 || totalDeals === 0 ? (
                <EmptyState
                  icon={CircleDollarSign}
                  title="ยังไม่มีดีล"
                  description="สร้างดีลใหม่หรือแปลงลูกค้ามุ่งหวังเพื่อเริ่มต้นไปป์ไลน์ของคุณ"
                  className="border-0 py-10"
                />
              ) : (
                <div className="space-y-4">
                  {breakdown.map((b) => (
                    <div key={b.id}>
                      <div className="mb-1 flex items-start justify-between gap-3 text-sm">
                        <span className="min-w-0 break-words font-medium">
                          {b.name}{" "}
                          <span className="text-muted-foreground">({b.count})</span>
                        </span>
                        <span className="shrink-0 whitespace-nowrap text-muted-foreground">
                          {formatCurrency(b.value)}
                        </span>
                      </div>
                      <div className="h-2 overflow-hidden rounded-full bg-muted">
                        <div
                          className={cn(
                            "h-full rounded-full",
                            b.is_won ? "bg-green-500" : "bg-primary"
                          )}
                          style={{ width: `${(b.value / maxValue) * 100}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        ) : null}

        {/* Upcoming activities */}
        <Card className={cn("min-w-0", !showPipeline && "lg:col-span-3")}>
          <CardHeader className="flex-row items-center justify-between gap-3">
            <CardTitle>งานที่ใกล้ถึงกำหนด</CardTitle>
            <Link href="/activities" className={HEADER_LINK}>
              ทั้งหมด <ArrowUpRight className="h-4 w-4" />
            </Link>
          </CardHeader>
          <CardContent>
            {(upcoming ?? []).length === 0 ? (
              <p className="py-6 text-center text-sm text-muted-foreground">
                ไม่มีงานที่ใกล้ถึงกำหนด เคลียร์หมดแล้ว 🎉
              </p>
            ) : (
              <ul className="space-y-3">
                {(upcoming ?? []).map((a) => {
                  // One that runs for a while is late only once it has ended.
                  const due = a.end_date ?? a.due_date;
                  const overdue = due && isPast(new Date(due));
                  return (
                    <li key={a.id} className="flex items-start justify-between gap-3">
                      <span className="min-w-0 break-words text-sm">{a.subject}</span>
                      {/* Late is said in words as well as in red. */}
                      {a.due_date ? (
                        overdue ? (
                          <Badge tone="danger" className="shrink-0">
                            เลยกำหนด {fmtDate(due)}
                          </Badge>
                        ) : (
                          <span className="shrink-0 whitespace-nowrap pt-0.5 text-xs text-muted-foreground">
                            {fmtDate(a.due_date)}
                          </span>
                        )
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Quick links */}
      <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-3">
        <QuickLink href="/leads" icon={UserPlus} title="เพิ่มลูกค้ามุ่งหวัง" />
        <QuickLink href="/contacts" icon={Users} title="เพิ่มผู้ติดต่อ" />
        <QuickLink href="/companies" icon={Building2} title="เพิ่มบริษัท" />
      </div>
    </div>
  );
}

function QuickLink({
  href,
  icon: Icon,
  title,
}: {
  href: string;
  icon: React.ComponentType<{ className?: string }>;
  title: string;
}) {
  return (
    <Link
      href={href}
      className="flex min-w-0 items-center gap-3 rounded-lg border border-border bg-card px-4 py-3 text-sm font-medium shadow-sm transition-[box-shadow,background-color] hover:shadow-md active:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-accent text-accent-foreground">
        <Icon className="h-4 w-4" />
      </span>
      <span className="min-w-0 break-words">{title}</span>
      <ArrowUpRight className="ml-auto h-4 w-4 shrink-0 text-muted-foreground" />
    </Link>
  );
}
