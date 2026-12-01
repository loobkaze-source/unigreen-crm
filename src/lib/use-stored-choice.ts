"use client";

import { useCallback, useSyncExternalStore } from "react";

/**
 * A choice remembered in this browser (localStorage), so a page opens on
 * whatever was picked last time. Only values in `allowed` are honoured — a
 * stale or hand-edited entry falls back to `fallback`. The server render and
 * the first client render use `fallback`; the stored value takes over right
 * after hydration.
 */
const EVENT = "stored-choice";
/** Holds the choice for this page load when localStorage refuses it. */
const memory = new Map<string, string>();

function subscribe(onChange: () => void) {
  window.addEventListener("storage", onChange);
  window.addEventListener(EVENT, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(EVENT, onChange);
  };
}

export function useStoredChoice<T extends string>(
  key: string,
  allowed: readonly T[],
  fallback: T
): [T, (next: T) => void] {
  const read = () => {
    let v: string | null | undefined = memory.get(key);
    try {
      v = localStorage.getItem(key) ?? v;
    } catch {
      // Storage blocked — the in-memory copy is all there is.
    }
    return v && (allowed as readonly string[]).includes(v) ? (v as T) : fallback;
  };
  const value = useSyncExternalStore(subscribe, read, () => fallback);
  const set = useCallback(
    (next: T) => {
      memory.set(key, next);
      try {
        localStorage.setItem(key, next);
      } catch {
        // Private mode — the choice just won't be remembered.
      }
      window.dispatchEvent(new Event(EVENT));
    },
    [key]
  );
  return [value, set];
}
