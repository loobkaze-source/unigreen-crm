import Link from "next/link";
import { ChartColumn, MapPin } from "lucide-react";
import { TAB_STRIP, tabClass } from "../service-board/tab-styles";

const TABS = [
  { key: "list", href: "/sites", label: "รายการไซต์", icon: MapPin },
  { key: "dashboard", href: "/sites/dashboard", label: "แดชบอร์ดแจ้งซ่อม", icon: ChartColumn },
] as const;

/** The list of sites, and what breaks at them. */
export function SitesTabs({ current }: { current: (typeof TABS)[number]["key"] }) {
  return (
    <nav aria-label="ไซต์งาน" className={TAB_STRIP}>
      {TABS.map(({ key, href, label, icon: Icon }) => (
        <Link
          key={key}
          href={href}
          aria-current={key === current ? "page" : undefined}
          className={tabClass(key === current)}
        >
          <Icon className="mr-1.5 h-4 w-4" /> {label}
        </Link>
      ))}
    </nav>
  );
}
