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

/*
 * The same, ticking every second: for a running clock such as the SLA
 * countdown. Only what shows the seconds should use it, so a whole page is
 * not drawn again every second.
 */
let nowS = Date.now();
const listenersS = new Set<() => void>();
let timerS: ReturnType<typeof setInterval> | null = null;

function subscribeS(cb: () => void) {
  listenersS.add(cb);
  if (!timerS) {
    nowS = Date.now();
    timerS = setInterval(() => {
      nowS = Date.now();
      listenersS.forEach((l) => l());
    }, 1000);
  }
  return () => {
    listenersS.delete(cb);
    if (!listenersS.size && timerS) {
      clearInterval(timerS);
      timerS = null;
    }
  };
}

export function useNowSeconds(): number | null {
  return useSyncExternalStore(
    subscribeS,
    () => nowS,
    () => null
  );
}
