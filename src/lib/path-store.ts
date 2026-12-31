"use client";

import { useMemo, useSyncExternalStore } from "react";
import { claimPathSave, parsePathSave, type PathSave } from "@/engine/path-save";
import { useProgress } from "./store";

/** The round of Off the beaten path, kept in this browser. It knows no country, so the lobby can read it without the game's data. */
const KEY = "geolarium:path";
const listeners = new Set<() => void>();
let cache: PathSave | null = null;
let read = false;

function readPathSave(): PathSave | null {
  if (read) return cache;
  read = true;
  try {
    cache = parsePathSave(JSON.parse(localStorage.getItem(KEY) ?? "null"));
  } catch {
    cache = null;
  }
  return cache;
}

const notify = () => listeners.forEach((listener) => listener());

function reload() {
  read = false;
  notify();
}

if (typeof window !== "undefined") {
  window.addEventListener("storage", (event) => {
    // A null key means the whole storage was cleared.
    if (event.key === null || event.key === KEY) reload();
  });
  // A page restored by the Back button missed what other pages saved meanwhile.
  window.addEventListener("pageshow", (event) => {
    if (event.persisted) reload();
  });
}

export function writePathSave(save: PathSave) {
  cache = save;
  read = true;
  try {
    localStorage.setItem(KEY, JSON.stringify(save));
  } catch {
    // Private mode or full storage: the round lasts as long as the page.
  }
  notify();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/** The saved round of whoever plays here now, or null when there is none. */
export function usePathSave(): PathSave | null {
  const save = useSyncExternalStore(subscribe, readPathSave, () => null);
  // The progress remembers its account after a sign-out, so the same player coming back goes on.
  const owner = useProgress()?.sync?.owner;
  return useMemo(() => claimPathSave(save, owner), [save, owner]);
}
