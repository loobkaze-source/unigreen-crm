"use client";

import { useSyncExternalStore } from "react";
import dynamic from "next/dynamic";
import { DESK_QUERY } from "@/lib/sidebar-state";

const KobuWidget = dynamic(() => import("./kobu-widget"), { ssr: false });

function subscribe(onChange: () => void) {
  const mq = window.matchMedia(DESK_QUERY);
  mq.addEventListener("change", onChange);
  return () => mq.removeEventListener("change", onChange);
}

/** KOBU, on the desktop layout only: a phone never downloads any of him. */
export function Kobu() {
  const desk = useSyncExternalStore(subscribe, () => window.matchMedia(DESK_QUERY).matches, () => false);
  return desk ? <KobuWidget /> : null;
}
