"use client";

import { useCallback, useMemo, useSyncExternalStore } from "react";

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

function readRaw(key: string): string | null {
  let v: string | null | undefined = memory.get(key);
  try {
    v = localStorage.getItem(key) ?? v;
  } catch {
    // Storage blocked — the in-memory copy is all there is.
  }
  return v ?? null;
}

function writeRaw(key: string, value: string) {
  memory.set(key, value);
  try {
    localStorage.setItem(key, value);
  } catch {
    // Private mode — the choice just won't be remembered.
  }
  window.dispatchEvent(new Event(EVENT));
}

export function useStoredChoice<T extends string>(
  key: string,
  allowed: readonly T[],
  fallback: T
): [T, (next: T) => void] {
  const read = () => {
    const v = readRaw(key);
    return v && (allowed as readonly string[]).includes(v) ? (v as T) : fallback;
  };
  const value = useSyncExternalStore(subscribe, read, () => fallback);
  const set = useCallback((next: T) => writeRaw(key, next), [key]);
  return [value, set];
}

/**
 * Several picks remembered together (stored as a JSON array). Starts empty on
 * the server; entries that no longer mean anything are for the caller to
 * ignore, since only it knows what is still valid.
 */
export function useStoredList(key: string): [string[], (next: string[]) => void] {
  // The raw string is the snapshot — a fresh array each read would never
  // compare equal and would re-render forever.
  const raw = useSyncExternalStore(subscribe, () => readRaw(key) ?? "", () => "");
  const list = useMemo(() => {
    try {
      const v = JSON.parse(raw || "[]");
      return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
    } catch {
      return [];
    }
  }, [raw]);
  const set = useCallback((next: string[]) => writeRaw(key, JSON.stringify(next)), [key]);
  return [list, set];
}
