"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import Image from "next/image";
import { usePathname, useRouter } from "next/navigation";
import {
  Box,
  Building2,
  CalendarDays,
  Camera,
  FileBarChart,
  ChevronDown,
  ClipboardCheck,
  ClipboardList,
  Construction,
  HardHat,
  Handshake,
  History,
  LifeBuoy,
  ListChecks,
  LogOut,
  MailCheck,
  MapPin,
  Menu,
  Package,
  PanelLeftClose,
  PanelLeftOpen,
  Repeat,
  ScanLine,
  Settings,
  ShieldCheck,
  UserCog,
  Users,
  Workflow,
  Wrench,
  X,
  type LucideIcon,
} from "lucide-react";
import { cn, initials } from "@/lib/utils";
import { ThemeToggle } from "@/components/app/theme-toggle";
import { NotificationBell } from "@/components/app/notification-bell";
import { ChatButton, ChatProvider } from "@/components/chat/chat-context";
import { LinkPending } from "@/components/ui/link-pending";
import { OpenRecordsInTabs } from "@/components/app/open-records-in-tabs";
import { Kobu } from "@/components/kobu/kobu";
import { LoadingScreen } from "@/components/ui/spinner";
import { BearPlate, bearFontVar } from "@/components/skins/bear";
import { MechaPlate, mechaFontVar } from "@/components/skins/mecha";
import { NavIcon } from "@/components/skins/nav-icon";
import { NimoPlate, nimoFontVar } from "@/components/skins/nimo";
import { PiratePoster, pirateFontVar } from "@/components/skins/pirate";
import { SkinStatusBar } from "@/components/skins/skin-status-bar";
import { SkinProvider } from "@/components/skins/skin-context";
import type { Skin } from "@/lib/skins";
import {
  TECH_ROUTES,
  TEAM_CALENDAR,
  TECH_HOME,
  TECH_CALENDAR,
  TECH_CAMERA,
  TECH_REPORT,
  isTechnicianAllowed,
  routeMatches,
} from "@/lib/nav-access";
import {
  canAssignSiteDuty,
  canQuote,
  canSeeTeamQueue,
  canUseDeals,
  hasRole,
  isTechnicianOnly,
  onRoster,
  PROJECT_ENGINEER,
  SITE_DUTY_ROLES,
} from "@/lib/roles";
import { DESK_QUERY, saveSidebarCollapsed } from "@/lib/sidebar-state";

type NavItem = {
  href: string;
  label: string;
  /** Short name for the bottom tab bar, where the full label cannot fit. */
  tab?: string;
  icon: LucideIcon;
};

// The sidebar, in sections: fifteen rows in one run cannot be scanned, four
// short groups can. The first group has no heading — it is the technician's
// own work and sits at the top by itself.
const NAV_SECTIONS: { label: string | null; items: NavItem[] }[] = [
  {
    label: null,
    items: [
      { href: TECH_HOME, label: "งานของฉัน", tab: "งาน", icon: ClipboardCheck },
      { href: TECH_CAMERA, label: "กล้องถ่ายรูป", tab: "กล้อง", icon: Camera },
      { href: TECH_CALENDAR, label: "ปฏิทินของฉัน", tab: "ปฏิทิน", icon: CalendarDays },
      { href: TEAM_CALENDAR, label: "คิวงานช่าง", tab: "คิวช่าง", icon: Users },
      // The technician's own week or month, for เบี้ยเลี้ยง — work-report.ts.
      { href: TECH_REPORT, label: "รายงานการทำงานของฉัน", tab: "รายงาน", icon: FileBarChart },
    ],
  },
  {
    // แดชบอร์ด is hidden for now; /dashboard sends people to the Service Board.
    label: "ลูกค้า",
    items: [
      { href: "/companies", label: "ลูกค้า", tab: "ลูกค้า", icon: Building2 },
      { href: "/contacts", label: "ผู้ติดต่อ", icon: Users },
      { href: "/deals", label: "ดีล", icon: Handshake },
      { href: "/sites", label: "ไซต์งาน", icon: MapPin },
      { href: "/assets", label: "Asset", icon: Box },
    ],
  },
  {
    label: "งานบริการ",
    items: [
      { href: "/service-board", label: "Service Board", tab: "บอร์ด", icon: ClipboardList },
      { href: "/cases", label: "เคส (แจ้งซ่อม, งานโครงการ)", tab: "เคส", icon: LifeBuoy },
      // Whoever writes quotations: one email to a district engineer for several jobs.
      { href: "/cases/erom-approval", label: "ขออนุมัติ EROM (CE07)", icon: MailCheck },
      { href: "/work-orders", label: "ใบงาน (แจกงานซ่อม/บริการ)", tab: "ใบงาน", icon: Wrench },
      // Project Managers only: takes technicians for a project site.
      { href: "/site-duty", label: "มอบหมาย Site-Duty", tab: "Site-Duty", icon: Construction },
      { href: "/service-contracts", label: "สัญญาบริการ", icon: Repeat },
      { href: "/warranties", label: "การรับประกัน", icon: ShieldCheck },
      // Where the QR on a stamped photo leads.
      { href: "/v", label: "ตรวจสอบรูปถ่าย", icon: ScanLine },
    ],
  },
  {
    label: "ทีมและคลัง",
    items: [
      { href: "/technicians", label: "กองช่าง", icon: HardHat },
      { href: "/products", label: "สินค้า", icon: Package },
      { href: "/activities", label: "กิจกรรม", icon: ListChecks },
    ],
  },
];

const NAV = NAV_SECTIONS.flatMap((s) => s.items);

// The bottom tab bar (below the sidebar layout): the screens each kind of user
// opens most, in this order. Whatever the role rules hide is dropped from it,
// so the bar never offers a page the sidebar would not.
const TABS_TECHNICIAN = [TECH_HOME, TECH_CAMERA, TECH_CALENDAR, TECH_REPORT];
const TABS_ENGINEER = [TECH_HOME, TECH_CAMERA, TEAM_CALENDAR, TECH_CALENDAR];
const TABS_TECHNICIAN_PLUS = [TECH_HOME, TECH_CAMERA, TECH_CALENDAR, "/work-orders", "/cases"];
const TABS_PROJECT = ["/site-duty", "/work-orders", "/companies", "/sites"];
const TABS_OFFICE = ["/service-board", "/cases", "/work-orders", "/companies"];

// Whether the sidebar layout (`desk:`) is what is on screen. Read through
// useSyncExternalStore so nothing touches matchMedia during render; the server
// answers "yes", which leaves the sidebar it renders fully usable.
function subscribeDesk(onChange: () => void) {
  const mq = window.matchMedia(DESK_QUERY);
  mq.addEventListener("change", onChange);
  return () => mq.removeEventListener("change", onChange);
}
const getIsDesk = () => window.matchMedia(DESK_QUERY).matches;
const getIsDeskOnServer = () => true;

const SIDEBAR_ID = "app-sidebar";

// One row of the sidebar. 44px under a thumb, 36px for a mouse on the desktop.
const NAV_ROW =
  "flex min-h-11 items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70 desk:pointer-fine:min-h-9";
const NAV_ROW_ACTIVE = "bg-primary text-white";
const NAV_ROW_IDLE =
  "text-slate-300 hover:bg-sidebar-accent hover:text-white active:bg-sidebar-accent/70";

// Icon buttons on the dark sidebar (close, fold, theme, account, sign out).
const SIDEBAR_ICON_BUTTON =
  "items-center justify-center rounded-md text-slate-400 hover:bg-sidebar-accent hover:text-white active:bg-sidebar-accent/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70";

// One tab of the bottom bar: a 20px icon over an 11px label, filling its
// column. The current tab is told apart by more than its colour — a pill
// behind the icon, a bar on the top edge, a heavier label — because outdoors,
// and in the dark theme, two blues and a grey are easy to confuse.
const TAB =
  "group relative flex min-w-0 flex-col items-center justify-center gap-0.5 px-1 text-center text-[11px] leading-4 transition-colors active:bg-muted/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring";
const TAB_ACTIVE = "font-semibold text-primary";
const TAB_IDLE = "font-medium text-muted-foreground hover:text-foreground";
const TAB_ICON = "flex h-7 w-12 items-center justify-center rounded-full transition-colors";
const TAB_MARK = "absolute left-1/2 top-0 h-0.5 w-8 -translate-x-1/2 rounded-b-full bg-primary";

// The sidebar footer's buttons: 44px, except for a mouse on the desktop, where
// three of them share the row with the account name.
const FOOTER_BUTTON_SIZE =
  "h-11 w-11 shrink-0 desk:pointer-fine:h-7 desk:pointer-fine:w-7";

// Icon buttons on the light top bar: a 44px target around a 20px icon.
const TOP_BAR_BUTTON =
  "flex h-11 w-11 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted active:bg-muted/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

/**
 * Whether a top-level item is the current page. The most specific item wins:
 * on /my-jobs/calendar only ปฏิทินของฉัน lights up, not งานของฉัน as well.
 */
const navActive = (pathname: string, href: string) =>
  routeMatches(pathname, href) &&
  !NAV.some(
    (o) => o.href !== href && o.href.startsWith(href + "/") && routeMatches(pathname, o.href)
  );

// กองช่าง opens into its own pages. `exact`: the roster lives at the group's
// own path, so it must not also light up while the calendar is open.
const TECHNICIANS_HREF = "/technicians";
const TECHNICIANS_NAV = [
  { href: "/technicians", label: "รายชื่อช่าง & ทีม", icon: Users, exact: true },
  { href: "/technicians/calendar", label: "ปฏิทินช่าง", icon: CalendarDays, exact: false },
  // Everyone's work report — what allowances are paid on; the page is admin-only.
  { href: "/technicians/report", label: "รายงานการทำงาน", icon: FileBarChart, exact: false, adminOnly: true },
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
  initialCollapsed = false,
  skin = null,
  children,
}: {
  user: { name: string; email: string; avatarUrl: string | null };
  orgName: string;
  appRoles?: string[];
  isAdmin?: boolean;
  initialCollapsed?: boolean;
  /** A personal look, for the users who have one (src/lib/skins.ts). */
  skin?: Skin | null;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  // Desktop only: fold the sidebar to an icon rail. Every class it drives is
  // desk:-prefixed, so the phone/tablet drawer always shows full labels.
  const [collapsed, setCollapsed] = useState(initialCollapsed);
  const pathname = usePathname();
  const router = useRouter();

  // For behaviour only (inert, the drawer's state) — never for layout, which
  // is all CSS so the server's markup is already right.
  const isDesk = useSyncExternalStore(subscribeDesk, getIsDesk, getIsDeskOnServer);
  // There is no drawer in the sidebar layout. A tablet turned to landscape, or
  // a window dragged wider, with the drawer open must not stay "open" — the
  // page behind would be left scroll-locked with nothing on screen to close.
  if (open && isDesk) setOpen(false);
  const closeButton = useRef<HTMLButtonElement>(null);
  // Whichever button opened the drawer (the hamburger or the เมนู tab), so
  // focus can go back to it. Noted at the click: by the time an effect runs,
  // the page behind is inert and has already dropped the focus.
  const opener = useRef<HTMLElement | null>(null);
  function openDrawer(e: React.MouseEvent<HTMLElement>) {
    opener.current = e.currentTarget;
    setOpen(true);
  }

  // Only a pure field technician gets the reduced nav — someone who is also
  // Sales or Safety still needs the rest of the app.
  const isTechnician = !isAdmin && isTechnicianOnly(appRoles);

  const isFieldTech = onRoster(appRoles);
  const dealsAllowed = canUseDeals(isAdmin, appRoles);
  const siteDutyAllowed = canAssignSiteDuty(isAdmin, appRoles);

  const isVisible = (item: NavItem) => {
    // "งานของฉัน" only means something for someone on the technician roster.
    if (routeMatches(item.href, TECH_HOME) && !isFieldTech) return false;
    // For Project Engineers; whoever has the full menu opens ปฏิทินช่าง instead.
    if (item.href === TEAM_CALENDAR && !(isTechnician && canSeeTeamQueue(isAdmin, appRoles)))
      return false;
    // Deals / the sales pipeline are for Sales only.
    if (item.href === "/deals" && !dealsAllowed) return false;
    if (item.href === "/site-duty" && !siteDutyAllowed) return false;
    if (item.href === "/cases/erom-approval" && !canQuote(isAdmin, appRoles)) return false;
    return !isTechnician || TECH_ROUTES.some((r) => routeMatches(item.href, r));
  };
  // A section none of whose rows this user may see is dropped, heading and all.
  const visibleSections = NAV_SECTIONS.map((s) => ({
    label: s.label,
    items: s.items.filter(isVisible),
  })).filter((s) => s.items.length > 0);

  // Phone/tablet tab bar: the few screens this user lives in, one tap away,
  // plus เมนู for everything else. Picked by role, then passed through the
  // same visibility rules as the sidebar.
  const tabHrefs = isTechnician
    ? hasRole(appRoles, PROJECT_ENGINEER)
      ? TABS_ENGINEER
      : TABS_TECHNICIAN
    : isFieldTech
      ? TABS_TECHNICIAN_PLUS
      : hasRole(appRoles, ...SITE_DUTY_ROLES)
        ? TABS_PROJECT
        : TABS_OFFICE;
  const tabBar = tabHrefs.flatMap((href) => NAV.find((i) => i.href === href && isVisible(i)) ?? []);

  const inSettings = pathname.startsWith("/users") || pathname.startsWith("/settings");
  // Any settings page, audit log included — lights the folded settings icon.
  const inSettingsGroup = SETTINGS_NAV.some((i) => routeMatches(pathname, i.href));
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

  function toggleCollapsed() {
    const next = !collapsed;
    setCollapsed(next);
    saveSidebarCollapsed(next);
  }

  // A group (กองช่าง, ตั้งค่า) can't unfold inside the rail, so a click there
  // widens the sidebar and opens the group. On a phone the cookie may still say
  // "collapsed" from the desktop, hence the layout check.
  function openGroup(toggle: () => void, setGroupOpen: (v: boolean) => void) {
    if (collapsed && isDesk) {
      toggleCollapsed();
      setGroupOpen(true);
    } else {
      toggle();
    }
  }

  // Shared bits for every row in the rail: centre the icon, hide the text.
  const rowRail = collapsed && "desk:justify-center desk:px-0";
  const hideInRail = collapsed && "desk:hidden";

  useEffect(() => {
    if (blocked) router.replace(TECH_HOME);
  }, [blocked, router]);

  // While the drawer is open it is a dialog in all but name: the page behind
  // must not scroll under the thumb, Escape closes it, and focus goes into it
  // and comes back to whatever opened it.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeButton.current?.focus({ preventScroll: true });
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prevOverflow;
      opener.current?.focus({ preventScroll: true });
    };
  }, [open]);

  // Closed, the drawer is only slid off screen — without this its links would
  // still take Tab stops and be read out by a screen reader.
  const drawerHidden = !open && !isDesk;

  const subNav = (items: { href: string; label: string; icon: LucideIcon; active: boolean }[]) => (
    <div className={cn("mt-1 space-y-1 border-l border-white/10 pl-3", hideInRail)}>
      {items.map((sub) => (
        <Link
          key={sub.href}
          href={sub.href}
          onClick={() => setOpen(false)}
          aria-current={sub.active ? "page" : undefined}
          className={cn(NAV_ROW, sub.active ? NAV_ROW_ACTIVE : NAV_ROW_IDLE)}
        >
          <NavIcon
            name={sub.href === TECHNICIANS_HREF ? "roster" : sub.href}
            icon={sub.icon}
            className="h-4 w-4"
          />
          <span className="truncate">{sub.label}</span>
        </Link>
      ))}
    </div>
  );

  return (
    <SkinProvider value={skin}>
    <ChatProvider>
    <div
      data-skin={skin ?? undefined}
      className={cn(
        skin === "pirate" && pirateFontVar,
        skin === "nimo" && nimoFontVar,
        skin === "bear" && bearFontVar,
        skin === "mecha" && mechaFontVar,
        // dvh: the height that is actually visible on a phone. With plain
        // 100vh a short page still scrolled by the height of the browser bar.
        // desk:print:block — desk: is emitted after print:, so a sheet wide
        // enough to match it would otherwise print as the sidebar grid.
        "min-h-screen supports-[height:100dvh]:min-h-dvh desk:grid desk:transition-[grid-template-columns] print:block desk:print:block",
        collapsed ? "desk:grid-cols-[64px_1fr]" : "desk:grid-cols-[256px_1fr]"
      )}
    >
      {skin ? <SkinStatusBar /> : null}

      {/* Mobile backdrop */}
      {open ? (
        <div
          className="fixed inset-0 z-30 bg-slate-900/40 desk:hidden"
          onClick={() => setOpen(false)}
        />
      ) : null}

      {/* Sidebar — a drawer below desk:, where it also pads itself clear of a
          notch. `invisible` does the hiding in CSS, so a closed drawer is out
          of reach even before the script has loaded. Visibility joins the
          transition only on the way out, so the slide-out is still seen; on
          the way in it has to flip at once, or the drawer could not take
          focus as it opens. */}
      <aside
        id={SIDEBAR_ID}
        inert={drawerHidden}
        aria-hidden={drawerHidden || undefined}
        className={cn(
          "fixed inset-y-0 left-0 z-40 flex w-[calc(16rem+env(safe-area-inset-left))] flex-col bg-sidebar pl-[env(safe-area-inset-left)] pt-[env(safe-area-inset-top)] text-sidebar-foreground transition-[transform,width] print:hidden",
          "desk:visible desk:sticky desk:top-0 desk:h-screen desk:w-64 desk:translate-x-0 desk:pl-0 supports-[height:100dvh]:desk:h-dvh",
          collapsed && "desk:w-16",
          open
            ? "translate-x-0"
            : "invisible -translate-x-full transition-[transform,width,visibility]"
        )}
      >
        <div
          className={cn(
            "flex h-14 shrink-0 items-center justify-between pl-5 pr-3 desk:h-16 desk:px-5",
            collapsed && "desk:justify-center desk:px-0"
          )}
        >
          <Link
            href="/"
            onClick={() => setOpen(false)}
            className={cn(
              "flex items-center rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70",
              hideInRail
            )}
          >
            <Image
              src="/brand/logo-dark.png"
              alt="Unicloud"
              width={144}
              height={45}
              priority
            />
          </Link>
          <button
            ref={closeButton}
            type="button"
            className={cn(SIDEBAR_ICON_BUTTON, "flex h-11 w-11 shrink-0 desk:hidden")}
            onClick={() => setOpen(false)}
            aria-label="ปิดเมนู"
          >
            <X className="h-5 w-5" />
          </button>
          <button
            type="button"
            className={cn(SIDEBAR_ICON_BUTTON, "hidden h-(--control-h) w-(--control-h) shrink-0 desk:inline-flex")}
            onClick={toggleCollapsed}
            aria-label={collapsed ? "ขยายเมนู" : "ย่อเมนู"}
            title={collapsed ? "ขยายเมนู" : "ย่อเมนู"}
          >
            {collapsed ? (
              <PanelLeftOpen className="h-5 w-5" />
            ) : (
              <PanelLeftClose className="h-5 w-5" />
            )}
          </button>
        </div>

        <div className={cn("px-3 pb-2", hideInRail)}>
          {skin === "pirate" ? (
            <PiratePoster name={user.name} orgName={orgName} />
          ) : skin === "nimo" ? (
            <NimoPlate name={user.name} orgName={orgName} />
          ) : skin === "bear" ? (
            <BearPlate name={user.name} orgName={orgName} />
          ) : skin === "mecha" ? (
            <MechaPlate name={user.name} orgName={orgName} />
          ) : (
            <div className="rounded-lg bg-sidebar-accent px-3 py-2 text-xs text-slate-400">
              พื้นที่ทำงาน
              <div className="truncate text-sm font-medium text-white">{orgName}</div>
            </div>
          )}
        </div>

        {/* overscroll-contain: reaching the end of the menu must not start
            dragging the page behind it. */}
        <nav
          aria-label="เมนูหลัก"
          className={cn(
            "min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 py-2",
            collapsed && "desk:px-2"
          )}
        >
          {visibleSections.map((section, index) => (
            <div
              key={section.label ?? "mine"}
              role="group"
              aria-label={section.label ?? undefined}
              className="space-y-1"
            >
              {section.label ? (
                <div
                  aria-hidden
                  className={cn(
                    "px-3 pb-1 pt-4 text-[11px] font-semibold tracking-wide text-sidebar-foreground/70",
                    // Nothing above the first heading to stand clear of.
                    index === 0 && "pt-1",
                    hideInRail
                  )}
                >
                  {section.label}
                </div>
              ) : null}
              {/* In the rail there is no room for a heading: a hairline marks
                  where one group ends and the next begins. */}
              {collapsed && index > 0 ? (
                <div className="mx-2 my-2 hidden border-t border-white/10 desk:block" />
              ) : null}
              {section.items.map((item) => {
                if (item.href === TECHNICIANS_HREF) {
                  return (
                    <div key={item.href}>
                      <button
                        type="button"
                        onClick={() =>
                          openGroup(() => setTechniciansOpen((o) => !o), setTechniciansOpen)
                        }
                        aria-expanded={techniciansOpen}
                        title={collapsed ? item.label : undefined}
                        className={cn(
                          NAV_ROW,
                          "w-full hover:bg-sidebar-accent hover:text-white active:bg-sidebar-accent/70",
                          inTechnicians ? "text-white" : "text-slate-300",
                          rowRail,
                          collapsed && inTechnicians && "desk:bg-primary"
                        )}
                      >
                        <NavIcon name={item.href} icon={item.icon} className="h-4.5 w-4.5" />
                        <span className={cn("truncate", hideInRail)}>{item.label}</span>
                        <ChevronDown
                          className={cn(
                            "ml-auto h-4 w-4 shrink-0 transition-transform",
                            techniciansOpen && "rotate-180",
                            hideInRail
                          )}
                        />
                      </button>
                      {techniciansOpen
                        ? subNav(
                            TECHNICIANS_NAV.filter((sub) => isAdmin || !("adminOnly" in sub)).map(
                              (sub) => ({
                                ...sub,
                                active: sub.exact
                                  ? pathname === sub.href
                                  : routeMatches(pathname, sub.href),
                              })
                            )
                          )
                        : null}
                    </div>
                  );
                }
                const active = navActive(pathname, item.href);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => setOpen(false)}
                    title={collapsed ? item.label : undefined}
                    aria-current={active ? "page" : undefined}
                    className={cn(NAV_ROW, active ? NAV_ROW_ACTIVE : NAV_ROW_IDLE, rowRail)}
                  >
                    <NavIcon name={item.href} icon={item.icon} className="h-4.5 w-4.5" />
                    <span className={cn("truncate", hideInRail)}>{item.label}</span>
                  </Link>
                );
              })}
            </div>
          ))}

          {isAdmin ? (
            // Set apart by a hairline: it belongs to none of the groups above.
            <div className="mt-3 border-t border-white/10 pt-3">
              <button
                type="button"
                onClick={() => openGroup(() => setSettingsOpen((o) => !o), setSettingsOpen)}
                aria-expanded={settingsOpen}
                title={collapsed ? "ตั้งค่า" : undefined}
                className={cn(
                  NAV_ROW,
                  NAV_ROW_IDLE,
                  "w-full",
                  rowRail,
                  collapsed && inSettingsGroup && "desk:bg-primary desk:text-white"
                )}
              >
                <NavIcon name="settings" icon={Settings} className="h-4.5 w-4.5" />
                <span className={cn("truncate", hideInRail)}>ตั้งค่า</span>
                <ChevronDown
                  className={cn(
                    "ml-auto h-4 w-4 shrink-0 transition-transform",
                    settingsOpen && "rotate-180",
                    hideInRail
                  )}
                />
              </button>
              {settingsOpen
                ? subNav(
                    SETTINGS_NAV.map((sub) => ({
                      ...sub,
                      active: routeMatches(pathname, sub.href),
                    }))
                  )
                : null}
            </div>
          ) : null}
        </nav>

        {/* In the drawer this is the account and, set apart at the far end,
            sign-out — nothing else. The theme toggle is in the top bar there,
            and the gear repeats the account link, so both are sidebar-only:
            three small buttons in a row under a thumb is how a technician
            gets signed out on site by accident. */}
        <div
          className={cn(
            "shrink-0 border-t border-white/10 p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]",
            collapsed && "desk:px-2"
          )}
        >
          <div
            className={cn(
              "flex items-center gap-2 px-2 py-1.5",
              collapsed && "desk:flex-col desk:px-0"
            )}
          >
            <Link
              href="/account"
              onClick={() => setOpen(false)}
              className={cn(
                "flex min-w-0 flex-1 items-center gap-3 rounded-md p-1 hover:bg-sidebar-accent active:bg-sidebar-accent/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70",
                collapsed && "desk:flex-none"
              )}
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
              <div className={cn("min-w-0 flex-1", hideInRail)}>
                <div className="truncate text-sm font-medium text-white">
                  {user.name}
                </div>
                <div className="truncate text-xs text-slate-400">{user.email}</div>
              </div>
            </Link>
            <ThemeToggle
              className={cn(SIDEBAR_ICON_BUTTON, "hidden desk:inline-flex", FOOTER_BUTTON_SIZE)}
            />
            {/* Mouse only, and not in the rail: beside two 44px buttons there
                is no room left for the name. */}
            <Link
              href="/account"
              onClick={() => setOpen(false)}
              className={cn(
                SIDEBAR_ICON_BUTTON,
                "hidden h-7 w-7 shrink-0",
                !collapsed && "desk:pointer-fine:inline-flex"
              )}
              title="ตั้งค่าบัญชี"
              aria-label="ตั้งค่าบัญชี"
            >
              <Settings className="h-4 w-4" />
            </Link>
            <form
              action="/auth/signout"
              method="post"
              // Asked only in the drawer, where it is one slip of a thumb away.
              onSubmit={(e) => {
                if (!isDesk && !window.confirm("ออกจากระบบ?")) e.preventDefault();
              }}
            >
              <button
                type="submit"
                className={cn(SIDEBAR_ICON_BUTTON, "flex", FOOTER_BUTTON_SIZE)}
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
      {/* inert while the drawer is open: it is behind the backdrop, so Tab must
          not wander into it. */}
      <div
        inert={open}
        className="flex min-h-screen min-w-0 flex-col supports-[height:100dvh]:min-h-dvh"
      >
        {/* Top bar, below desk: only. It stays put while the page scrolls, so
            the menu is never a long scroll away — except on a phone held
            sideways, where two fixed bars would leave too little of a ~390px
            tall screen for the page; there it scrolls off and the tab bar
            carries the menu. Under the drawer's backdrop (z-30). */}
        <header className="sticky top-0 z-20 flex h-[calc(3.5rem+env(safe-area-inset-top))] shrink-0 items-center gap-2 border-b border-border bg-card pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] pt-[env(safe-area-inset-top)] desk:hidden print:hidden [@media(max-height:28rem)]:static">
          {/* The negative margins put the icons, not their 44px targets, on
              the bar's 16px gutter. */}
          <button
            type="button"
            onClick={openDrawer}
            className={cn(TOP_BAR_BUTTON, "-ml-3")}
            aria-label="เปิดเมนู"
            aria-expanded={open}
            aria-controls={SIDEBAR_ID}
          >
            <Menu className="h-5 w-5" />
          </button>
          <Link
            href="/"
            className="flex shrink-0 items-center rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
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
          </Link>
          <div className="-mr-3 ml-auto flex items-center">
            <ChatButton className={TOP_BAR_BUTTON} />
            <NotificationBell className={TOP_BAR_BUTTON} />
            <ThemeToggle className={TOP_BAR_BUTTON} iconClassName="h-5 w-5" />
          </div>
        </header>

        {/* Desk only: chat and the bell, top right, where the sidebar has no room for
            it. Stays put while the page scrolls, as the phone's bar does. */}
        <div className="sticky top-0 z-20 hidden h-12 shrink-0 items-center justify-end border-b border-border bg-card px-6 desk:flex print:hidden">
          <ChatButton className={cn(TOP_BAR_BUTTON, "h-10 w-10")} />
          <NotificationBell className={cn(TOP_BAR_BUTTON, "h-10 w-10")} />
        </div>

        <OpenRecordsInTabs />
        <main
          className={cn(
            "min-w-0 flex-1 pt-4 sm:pt-6",
            // The usual gutter, or the notch's width where that is wider: with
            // viewport-fit=cover iOS no longer insets a landscape page itself.
            "pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))]",
            "sm:pl-[max(1.5rem,env(safe-area-inset-left))] sm:pr-[max(1.5rem,env(safe-area-inset-right))]",
            "desk:px-8",
            // Room for the fixed tab bar (3.5rem + the home indicator) and a
            // gap above it, so the last row is never covered.
            "pb-[calc(4.5rem+env(safe-area-inset-bottom))] desk:pb-6",
            // And room to scroll the last row clear of KOBU, while he is out.
            "desk:[body:has([data-kobu=out])_&]:pb-30",
            // desk: is emitted after print:, so on a sheet wide enough to match
            // it the paddings above would come back without the second class.
            "print:p-0 desk:print:p-0"
          )}
        >
          {/* Capped and centred: on a very wide monitor, text lines and
              two-column forms would otherwise run the whole width. */}
          <div className="mx-auto w-full max-w-[1600px]">
            {blocked ? <LoadingScreen label="กำลังเปลี่ยนหน้า…" /> : children}
          </div>
        </main>
      </div>

      {/* Not on แชท: he would stand on the button that sends. */}
      {pathname === "/chat" ? null : <Kobu />}

      {/* Tab bar — everyone, below desk:. Exactly 3.5rem tall plus the home
          indicator: pages place their own bottom bars against that number.
          z-20, so the drawer's backdrop dims it along with the page. */}
      <nav
        aria-label="เมนูลัด"
        inert={open}
        className="fixed inset-x-0 bottom-0 z-20 grid h-[calc(3.5rem+env(safe-area-inset-bottom))] border-t border-border bg-card pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] desk:hidden print:hidden"
        style={{ gridTemplateColumns: `repeat(${tabBar.length + 1}, minmax(0, 1fr))` }}
      >
        {tabBar.map((item) => {
          const active = navActive(pathname, item.href);
          return (
            <Link
              key={item.href}
              href={item.href}
              title={item.label}
              aria-current={active ? "page" : undefined}
              className={cn(TAB, active ? TAB_ACTIVE : TAB_IDLE)}
            >
              {active ? <span aria-hidden className={TAB_MARK} /> : null}
              <span className={cn(TAB_ICON, active ? "bg-accent" : "group-hover:bg-muted")}>
                {/* Spins while this tab is still loading. */}
                <LinkPending className="h-5 w-5">
                  <NavIcon name={item.href} icon={item.icon} className="h-5 w-5" />
                </LinkPending>
              </span>
              <span className="max-w-full truncate">{item.tab ?? item.label}</span>
            </Link>
          );
        })}
        {/* Everything the tabs leave out. Lit while the drawer is open. */}
        <button
          type="button"
          onClick={openDrawer}
          aria-expanded={open}
          aria-controls={SIDEBAR_ID}
          className={cn(TAB, open ? TAB_ACTIVE : TAB_IDLE)}
        >
          {open ? <span aria-hidden className={TAB_MARK} /> : null}
          <span className={cn(TAB_ICON, open ? "bg-accent" : "group-hover:bg-muted")}>
            <Menu className="h-5 w-5" />
          </span>
          <span className="max-w-full truncate">เมนู</span>
        </button>
      </nav>
    </div>
    </ChatProvider>
    </SkinProvider>
  );
}
