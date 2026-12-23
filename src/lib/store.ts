"use client";

import { useSyncExternalStore } from "react";
import type { Stamp } from "@/engine/events";
import { emptyProgress, migrate, PROGRESS_VERSION, serializeProgress, type Progress } from "@/engine/progress";
import { keepUnsaved } from "@/engine/saves";

/**
 * The player's progress, kept in localStorage and shared by every component
 * through useSyncExternalStore. Every tab of the site saves the whole
 * progress, so each one brings in what the others saved before it writes
 * (`catchUp`).
 */
const KEY = "geolarium:progress";
const listeners = new Set<() => void>();
let cache: Progress | null = null;
/** The save as this tab last read or wrote it. */
let seen: string | null = null;

const notify = () => listeners.forEach((listener) => listener());

function parse(raw: string | null): { progress: Progress; mergeable: boolean } {
  try {
    const save = JSON.parse(raw ?? "null");
    // A cleared save, or one of another version, is never written over with what this tab holds.
    return { progress: migrate(save), mergeable: save?.version === PROGRESS_VERSION };
  } catch {
    return { progress: emptyProgress(), mergeable: false };
  }
}

/** Progress as saved now, for code outside React. */
export function readProgress(): Progress {
  if (cache) return cache;
  try {
    seen = localStorage.getItem(KEY);
  } catch {
    seen = null;
  }
  cache = parse(seen).progress;
  return cache;
}

function save(progress: Progress) {
  const raw = JSON.stringify(serializeProgress(progress));
  try {
    localStorage.setItem(KEY, raw);
    seen = raw;
  } catch {
    // Private mode or full storage: the game still works for this visit.
  }
}

/**
 * Brings in what another tab saved since this one last looked, without
 * dropping what that save wrote over. True when the save lacks something this
 * tab holds, and so has to be written again.
 */
function catchUp(): boolean {
  const mine = readProgress();
  let raw: string | null;
  try {
    raw = localStorage.getItem(KEY);
  } catch {
    return false;
  }
  if (raw === seen) return false;
  seen = raw;
  const { progress, mergeable } = parse(raw);
  cache = mergeable ? keepUnsaved(progress, mine) : progress;
  return cache !== progress;
}

/** Reads the save again, for a page that may have missed what another one wrote. */
export function reloadProgress() {
  cache = null;
  notify();
}

if (typeof window !== "undefined") {
  // Listened to from the start, so whoever reacts to these events reads the progress anew.
  window.addEventListener("storage", (event) => {
    // A null key means the whole storage was cleared. A cleared save is gone, even if another tab already wrote a new one.
    if (event.key === null || (event.key === KEY && event.newValue === null)) return reloadProgress();
    if (event.key !== KEY) return;
    const before = readProgress();
    if (catchUp()) save(readProgress());
    if (readProgress() !== before) notify();
  });
  // A page restored by the Back button missed what other pages saved meanwhile.
  window.addEventListener("pageshow", (event) => {
    if (event.persisted) reloadProgress();
  });
}

/** Calls `listener` whenever progress changes, in this tab or another. */
export function subscribeProgress(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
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
  const before = readProgress();
  const unsaved = catchUp();
  const current = readProgress();
  cache = update(current);
  if (cache !== current || unsaved) save(cache);
  if (cache !== before) notify();
}
