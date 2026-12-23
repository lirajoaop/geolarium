"use client";

import { useSyncExternalStore } from "react";
import type { Stamp } from "@/engine/events";
import { emptyProgress, migrate, serializeProgress, type Progress } from "@/engine/progress";

/**
 * The player's progress, kept in localStorage and shared by every component
 * through useSyncExternalStore. Other tabs stay in sync via storage events.
 */
const KEY = "geolarium:progress";
const listeners = new Set<() => void>();
let cache: Progress | null = null;

/** Progress as saved now, for code outside React. */
export function readProgress(): Progress {
  if (cache) return cache;
  try {
    cache = migrate(JSON.parse(localStorage.getItem(KEY) ?? "null"));
  } catch {
    cache = emptyProgress();
  }
  return cache;
}

/** Reads the save again, for a page that may have missed what another one wrote. */
export function reloadProgress() {
  cache = null;
  listeners.forEach((listener) => listener());
}

// A page restored by the Back button missed what other pages saved meanwhile.
// Listened to from the start, so whoever reacts to the return reads it anew.
if (typeof window !== "undefined") {
  window.addEventListener("pageshow", (event) => {
    if (event.persisted) reloadProgress();
  });
}

/** Calls `listener` whenever progress changes, in this tab or another. */
export function subscribeProgress(listener: () => void) {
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
  return useSyncExternalStore(subscribeProgress, readProgress, () => null);
}

/** A unique id and the current time for a new event. */
export function newStamp(): Stamp {
  return { id: crypto.randomUUID(), at: Date.now() };
}

export function updateProgress(update: (progress: Progress) => Progress) {
  const next = update(readProgress());
  if (next === cache) return;
  cache = next;
  try {
    localStorage.setItem(KEY, JSON.stringify(serializeProgress(cache)));
  } catch {
    // Private mode or full storage: the game still works for this visit.
  }
  listeners.forEach((listener) => listener());
}
