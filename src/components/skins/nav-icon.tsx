"use client";

import type { LucideIcon } from "lucide-react";
import { useSkin } from "@/components/skins/skin-context";
import { cn } from "@/lib/utils";

/*
 * Pictures for the menu under a personal skin: public/skins/<skin>/icons.webp,
 * one sheet of 5 columns by 5 rows. The number is the cell, counted from the
 * top left; every skin's sheet keeps this order.
 */
const COLS = 5;
const ROWS = 5;
const CELL: Record<string, number> = {
  "/my-jobs": 0,
  "/my-jobs/camera": 1,
  "/my-jobs/calendar": 2,
  "/technicians/calendar": 2,
  "/my-jobs/team-calendar": 3,
  roster: 3,
  "/my-jobs/report": 4,
  "/technicians/report": 4,
  "/companies": 5,
  "/contacts": 6,
  "/users": 6,
  "/deals": 7,
  "/sites": 8,
  "/assets": 9,
  "/service-board": 10,
  "/settings/service-boards": 10,
  "/cases": 11,
  "/work-orders": 12,
  "/site-duty": 13,
  "/service-contracts": 14,
  "/warranties": 15,
  "/v": 16,
  "/technicians": 17,
  "/products": 18,
  "/activities": 19,
  settings: 20,
  "/audit-log": 21,
  "/settings/pipelines": 22,
};

/**
 * A menu row's icon: the skin's picture for `name` (the page's path) when the
 * user has a skin, and the line icon for everyone else or for a page the
 * sheet has no picture of. The picture is drawn at 26px, since it carries more
 * than a line does, and its margin gives that back so no row grows.
 */
export function NavIcon({
  name,
  icon: Icon,
  className,
}: {
  name: string;
  icon: LucideIcon;
  /** Size of the line icon. */
  className?: string;
}) {
  const skin = useSkin();
  const cell = CELL[name];
  if (!skin || cell === undefined) return <Icon className={cn("shrink-0", className)} />;
  return (
    <span
      aria-hidden
      className="-m-1 inline-block h-6.5 w-6.5 shrink-0 bg-no-repeat"
      style={{
        backgroundImage: `url("/skins/${skin}/icons.webp")`,
        backgroundSize: `${COLS * 100}% ${ROWS * 100}%`,
        backgroundPosition: `${((cell % COLS) / (COLS - 1)) * 100}% ${(Math.floor(cell / COLS) / (ROWS - 1)) * 100}%`,
      }}
    />
  );
}
