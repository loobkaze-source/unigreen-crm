"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { usePathname, useRouter } from "next/navigation";
import {
  Box,
  Building2,
  CalendarDays,
  ChevronDown,
  ClipboardCheck,
  ClipboardList,
  HardHat,
  Handshake,
  History,
  LayoutDashboard,
  LifeBuoy,
  ListChecks,
  LogOut,
  MapPin,
  Menu,
  Package,
  Repeat,
  Settings,
  ShieldCheck,
  UserCog,
  Users,
  Workflow,
  Wrench,
  X,
} from "lucide-react";
import { cn, initials } from "@/lib/utils";
import { ThemeToggle } from "@/components/app/theme-toggle";
import { LinkPending } from "@/components/ui/link-pending";
import { OpenRecordsInTabs } from "@/components/app/open-records-in-tabs";
import { LoadingScreen } from "@/components/ui/spinner";
import { TECH_ROUTES, TECH_HOME, isTechnicianAllowed, routeMatches } from "@/lib/nav-access";
import { canUseDeals, isTechnicianOnly } from "@/lib/roles";

const NAV = [
  { href: "/my-jobs", label: "งานของฉัน", icon: ClipboardCheck },
  { href: "/dashboard", label: "แดชบอร์ด", icon: LayoutDashboard },
  { href: "/companies", label: "ลูกค้า", icon: Building2 },
  { href: "/contacts", label: "ผู้ติดต่อ", icon: Users },
  { href: "/deals", label: "ดีล", icon: Handshake },
  { href: "/sites", label: "ไซต์งาน", icon: MapPin },
  { href: "/assets", label: "Asset", icon: Box },
  { href: "/service-board", label: "Service Board", icon: ClipboardList },
  { href: "/cases", label: "เคส (แจ้งซ่อม)", icon: LifeBuoy },
  { href: "/work-orders", label: "ใบงาน (แจกงานซ่อม/บริการ)", icon: Wrench },
  { href: "/service-contracts", label: "สัญญาบริการ", icon: Repeat },
  { href: "/warranties", label: "การรับประกัน", icon: ShieldCheck },
  { href: "/technicians", label: "กองช่าง", icon: HardHat },
  { href: "/products", label: "สินค้า", icon: Package },
  { href: "/activities", label: "กิจกรรม", icon: ListChecks },
] as const;

// กองช่าง opens into its own pages. `exact`: the roster lives at the group's
// own path, so it must not also light up while the calendar is open.
const TECHNICIANS_HREF = "/technicians";
const TECHNICIANS_NAV = [
  { href: "/technicians", label: "รายชื่อช่าง & ทีม", icon: Users, exact: true },
  { href: "/technicians/calendar", label: "ปฏิทินช่าง", icon: CalendarDays, exact: false },
];

// Admin-only settings submenu.
const SETTINGS_NAV = [
  { href: "/users", label: "ผู้ใช้", icon: UserCog },
  { href: "/audit-log", label: "ประวัติการเปลี่ยนแปลง", icon: History },
  { href: "/settings/pipelines", label: "ไปป์ไลน์", icon: Workflow },
  { href: "/settings/service-boards", label: "Service Board", icon: Wrench },
];

export function AppShell({
  user,
  orgName,
  appRoles = [],
  isAdmin = false,
  children,
}: {
  user: { name: string; email: string; avatarUrl: string | null };
  orgName: string;
  appRoles?: string[];
  isAdmin?: boolean;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();
  const router = useRouter();

  // Only a pure field technician gets the reduced nav — someone who is also
  // Sales or Safety still needs the rest of the app.
  const isTechnician = !isAdmin && isTechnicianOnly(appRoles);

  const isFieldTech = appRoles.includes("Technician");
  const dealsAllowed = canUseDeals(isAdmin, appRoles);

  const visibleNav = NAV.filter((item) => {
    // "งานของฉัน" only means something for someone on the technician roster.
    if (item.href === TECH_HOME && !isFieldTech) return false;
    // Deals / the sales pipeline are for Sales only.
    if (item.href === "/deals" && !dealsAllowed) return false;
    return !isTechnician || TECH_ROUTES.some((r) => r === item.href);
  });

  // Phone/tablet shortcut bar for field technicians: the handful of screens
  // they use on site, one tap away instead of behind the hamburger. A pure
  // technician only has /my-jobs, so the bar would be a single tab — not worth
  // the screen space, hence the length check.
  const tabCandidates = isFieldTech
    ? visibleNav.filter((i) =>
        [TECH_HOME, "/work-orders", "/assets", "/cases"].includes(i.href)
      )
    : [];
  const tabBar = tabCandidates.length > 1 ? tabCandidates : [];

  const inSettings = pathname.startsWith("/users") || pathname.startsWith("/settings");
  const [settingsOpen, setSettingsOpen] = useState(inSettings);
  const inTechnicians = routeMatches(pathname, TECHNICIANS_HREF);
  const [techniciansOpen, setTechniciansOpen] = useState(inTechnicians);

  // On every route change: close the mobile drawer (links in the tab bar and
  // programmatic redirects don't run the sidebar links' onClick), and unfold
  // the settings submenu when the destination lives inside it — otherwise the
  // current page would have no highlighted entry.
  const [prevPath, setPrevPath] = useState(pathname);
  if (prevPath !== pathname) {
    setPrevPath(pathname);
    if (open) setOpen(false);
    if (inSettings && !settingsOpen) setSettingsOpen(true);
    if (inTechnicians && !techniciansOpen) setTechniciansOpen(true);
  }

  const blocked = isTechnician && !isTechnicianAllowed(pathname);

  useEffect(() => {
    if (blocked) router.replace(TECH_HOME);
  }, [blocked, router]);

  return (
    <div className="min-h-screen lg:grid lg:grid-cols-[256px_1fr] print:block">
      {/* Mobile backdrop */}
      {open ? (
        <div
          className="fixed inset-0 z-30 bg-slate-900/40 lg:hidden"
          onClick={() => setOpen(false)}
        />
      ) : null}

      {/* Sidebar */}
      <aside
        className={cn(
          "fixed inset-y-0 left-0 z-40 flex w-64 flex-col bg-sidebar text-sidebar-foreground transition-transform print:hidden",
          "lg:sticky lg:top-0 lg:h-screen lg:translate-x-0",
          open ? "translate-x-0" : "-translate-x-full"
        )}
      >
        <div className="flex h-16 items-center justify-between px-5">
          <Link href="/dashboard" className="flex items-center">
            <Image
              src="/brand/logo-dark.png"
              alt="Unicloud"
              width={144}
              height={45}
              priority
            />
          </Link>
          <button
            className="rounded-md p-1 text-slate-400 hover:text-white lg:hidden"
            onClick={() => setOpen(false)}
            aria-label="ปิดเมนู"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="px-3 pb-2">
          <div className="rounded-lg bg-sidebar-accent px-3 py-2 text-xs text-slate-400">
            พื้นที่ทำงาน
            <div className="truncate text-sm font-medium text-white">{orgName}</div>
          </div>
        </div>

        <nav className="min-h-0 flex-1 space-y-1 overflow-y-auto px-3 py-2">
          {visibleNav.map((item) => {
            if (item.href === TECHNICIANS_HREF) {
              return (
                <div key={item.href}>
                  <button
                    onClick={() => setTechniciansOpen((o) => !o)}
                    aria-expanded={techniciansOpen}
                    className={cn(
                      "flex w-full items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition-colors hover:bg-sidebar-accent hover:text-white",
                      inTechnicians ? "text-white" : "text-slate-300"
                    )}
                  >
                    <item.icon className="h-4.5 w-4.5" />
                    {item.label}
                    <ChevronDown
                      className={cn(
                        "ml-auto h-4 w-4 transition-transform",
                        techniciansOpen && "rotate-180"
                      )}
                    />
                  </button>
                  {techniciansOpen ? (
                    <div className="mt-1 space-y-1 border-l border-white/10 pl-3">
                      {TECHNICIANS_NAV.map((sub) => {
                        const active = sub.exact
                          ? pathname === sub.href
                          : routeMatches(pathname, sub.href);
                        return (
                          <Link
                            key={sub.href}
                            href={sub.href}
                            onClick={() => setOpen(false)}
                            className={cn(
                              "flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition-colors",
                              active
                                ? "bg-primary text-white"
                                : "text-slate-300 hover:bg-sidebar-accent hover:text-white"
                            )}
                          >
                            <sub.icon className="h-4 w-4" />
                            {sub.label}
                          </Link>
                        );
                      })}
                    </div>
                  ) : null}
                </div>
              );
            }
            const active = routeMatches(pathname, item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setOpen(false)}
                className={cn(
                  "flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition-colors",
                  active
                    ? "bg-primary text-white"
                    : "text-slate-300 hover:bg-sidebar-accent hover:text-white"
                )}
              >
                <item.icon className="h-4.5 w-4.5" />
                {item.label}
              </Link>
            );
          })}

          {isAdmin ? (
            <div className="pt-1">
              <button
                onClick={() => setSettingsOpen((o) => !o)}
                className="flex w-full items-center gap-3 rounded-md px-3 py-2 text-sm font-medium text-slate-300 transition-colors hover:bg-sidebar-accent hover:text-white"
              >
                <Settings className="h-4.5 w-4.5" />
                ตั้งค่า
                <ChevronDown
                  className={cn(
                    "ml-auto h-4 w-4 transition-transform",
                    settingsOpen && "rotate-180"
                  )}
                />
              </button>
              {settingsOpen ? (
                <div className="mt-1 space-y-1 border-l border-white/10 pl-3">
                  {SETTINGS_NAV.map((item) => {
                    const active = routeMatches(pathname, item.href);
                    return (
                      <Link
                        key={item.href}
                        href={item.href}
                        onClick={() => setOpen(false)}
                        className={cn(
                          "flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition-colors",
                          active
                            ? "bg-primary text-white"
                            : "text-slate-300 hover:bg-sidebar-accent hover:text-white"
                        )}
                      >
                        <item.icon className="h-4 w-4" />
                        {item.label}
                      </Link>
                    );
                  })}
                </div>
              ) : null}
            </div>
          ) : null}
        </nav>

        <div className="border-t border-white/10 p-3">
          <div className="flex items-center gap-2 px-2 py-1.5">
            <Link
              href="/account"
              onClick={() => setOpen(false)}
              className="flex min-w-0 flex-1 items-center gap-3 rounded-md p-1 hover:bg-sidebar-accent"
              title="บัญชีของฉัน"
            >
              {user.avatarUrl ? (
                <Image
                  src={user.avatarUrl}
                  alt=""
                  width={36}
                  height={36}
                  className="h-9 w-9 shrink-0 rounded-full object-cover"
                />
              ) : (
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-semibold text-white">
                  {initials(user.name)}
                </span>
              )}
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-medium text-white">
                  {user.name}
                </div>
                <div className="truncate text-xs text-slate-400">{user.email}</div>
              </div>
            </Link>
            <ThemeToggle className="rounded-md p-1.5 text-slate-400 hover:bg-sidebar-accent hover:text-white" />
            <Link
              href="/account"
              onClick={() => setOpen(false)}
              className="rounded-md p-1.5 text-slate-400 hover:bg-sidebar-accent hover:text-white"
              title="ตั้งค่าบัญชี"
              aria-label="ตั้งค่าบัญชี"
            >
              <Settings className="h-4 w-4" />
            </Link>
            <form action="/auth/signout" method="post">
              <button
                type="submit"
                className="rounded-md p-1.5 text-slate-400 hover:bg-sidebar-accent hover:text-white"
                title="ออกจากระบบ"
                aria-label="ออกจากระบบ"
              >
                <LogOut className="h-4 w-4" />
              </button>
            </form>
          </div>
        </div>
      </aside>

      {/* Main column. min-w-0 matters: as a grid/flex item this defaults to
          min-width:auto, so a wide child (the deals board) would stretch the
          whole column past the viewport and scroll the entire page sideways —
          carrying the page header and its buttons out of reach. With min-w-0
          the column stays viewport-width and inner overflow-x-auto containers
          do the scrolling themselves. */}
      <div className="flex min-h-screen min-w-0 flex-col">
        {/* Mobile top bar */}
        <div className="flex h-16 items-center gap-3 border-b border-border bg-card px-4 lg:hidden print:hidden">
          <button
            onClick={() => setOpen(true)}
            className="rounded-md p-2 text-muted-foreground hover:bg-muted"
            aria-label="เปิดเมนู"
          >
            <Menu className="h-5 w-5" />
          </button>
          <Image
            src="/brand/logo-light.png"
            alt="Unicloud"
            width={120}
            height={38}
            className="dark:hidden"
          />
          <Image
            src="/brand/logo-dark.png"
            alt="Unicloud"
            width={120}
            height={38}
            className="hidden dark:block"
          />
          <ThemeToggle className="ml-auto rounded-md p-2 text-muted-foreground hover:bg-muted" />
        </div>

        <OpenRecordsInTabs />
        <main
          className={cn(
            "min-w-0 flex-1 px-4 py-6 sm:px-6 lg:px-8 print:p-0",
            // Room for the fixed tab bar so the last row is never covered.
            tabBar.length > 0 && "pb-24 lg:pb-6"
          )}
        >
          {blocked ? <LoadingScreen label="กำลังเปลี่ยนหน้า…" /> : children}
        </main>
      </div>

      {/* Field-technician tab bar — phones and tablets only. */}
      {tabBar.length > 0 ? (
        <nav
          className="fixed inset-x-0 bottom-0 z-30 grid border-t border-border bg-card pb-[env(safe-area-inset-bottom)] lg:hidden print:hidden"
          style={{ gridTemplateColumns: `repeat(${tabBar.length}, minmax(0, 1fr))` }}
        >
          {tabBar.map((item) => {
            const active = routeMatches(pathname, item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={cn(
                  "flex flex-col items-center gap-0.5 py-2.5 text-[11px] font-medium active:bg-muted",
                  active ? "text-primary" : "text-muted-foreground"
                )}
              >
                {/* Spins while this tab is still loading. */}
                <LinkPending className="h-5 w-5">
                  <item.icon className="h-5 w-5" />
                </LinkPending>
                {item.label}
              </Link>
            );
          })}
        </nav>
      ) : null}
    </div>
  );
}
