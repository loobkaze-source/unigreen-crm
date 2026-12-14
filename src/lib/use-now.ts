"use client";

import { useSyncExternalStore } from "react";

/**
 * The current time, ticking once a minute; null during the server render and
 * hydration. A countdown worked out on the server would be minutes stale by
 * the time it reached the browser and would not match what the browser works
 * out, so anything relative to "now" waits for the browser.
 */
let now = Date.now();
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setInterval> | null = null;

function subscribe(cb: () => void) {
  listeners.add(cb);
  if (!timer) {
    now = Date.now();
    timer = setInterval(() => {
      now = Date.now();
      listeners.forEach((l) => l());
    }, 60_000);
  }
  return () => {
    listeners.delete(cb);
    if (!listeners.size && timer) {
      clearInterval(timer);
      timer = null;
    }
  };
}

export function useNow(): number | null {
  return useSyncExternalStore(
    subscribe,
    () => now,
    () => null
  );
}
