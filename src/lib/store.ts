"use client";

import { useSyncExternalStore } from "react";
import { emptyProgress, migrate, type Progress } from "@/engine/progress";

/**
 * The player's progress, kept in localStorage and shared by every component
 * through useSyncExternalStore. Other tabs stay in sync via storage events.
 */
const KEY = "geolarium:progress";
const listeners = new Set<() => void>();
let cache: Progress | null = null;

function read(): Progress {
  if (cache) return cache;
  try {
    cache = migrate(JSON.parse(localStorage.getItem(KEY) ?? "null"));
  } catch {
    cache = emptyProgress();
  }
  return cache;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  const onStorage = (event: StorageEvent) => {
    if (event.key !== KEY) return;
    cache = null;
    listener();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

/** Saved progress, or null while rendering on the server. */
export function useProgress(): Progress | null {
  return useSyncExternalStore(subscribe, read, () => null);
}

export function updateProgress(update: (progress: Progress) => Progress) {
  cache = update(read());
  try {
    localStorage.setItem(KEY, JSON.stringify(cache));
  } catch {
    // Private mode or full storage: the game still works for this visit.
  }
  listeners.forEach((listener) => listener());
}
