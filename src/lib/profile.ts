"use client";

import { useSyncExternalStore } from "react";
import { EMPTY_PROFILE, parseProfile, type Profile } from "@/engine/profile";

/**
 * The player's profile, kept in localStorage apart from the progress: none of
 * it is game history. Every tab saves the whole profile, so each one reads what
 * the others saved before it writes.
 */
const KEY = "geolarium:profile";
const listeners = new Set<() => void>();
let cache: Profile | null = null;
/** The save as this tab last read or wrote it. */
let seen: string | null = null;

const notify = () => listeners.forEach((listener) => listener());

function parse(raw: string | null): Profile {
  try {
    return parseProfile(JSON.parse(raw ?? "null"));
  } catch {
    return EMPTY_PROFILE;
  }
}

/** The profile as saved now, by whichever tab. */
function load(): Profile {
  let raw = seen;
  try {
    raw = localStorage.getItem(KEY);
  } catch {
    // Storage blocked: the choices last for this visit.
  }
  if (!cache || raw !== seen) cache = parse(raw);
  seen = raw;
  return cache;
}

/** The profile as this tab last saw it, for code outside React. */
export const readProfile = (): Profile => cache ?? load();

/** Brings in what another page saved. */
function catchUp() {
  const before = readProfile();
  if (load() !== before) notify();
}

if (typeof window !== "undefined") {
  window.addEventListener("storage", (event) => {
    // A null key means the whole storage was cleared.
    if (event.key === KEY || event.key === null) catchUp();
  });
  // A page restored by the Back button missed what other pages saved meanwhile.
  window.addEventListener("pageshow", (event) => {
    if (event.persisted) catchUp();
  });
}

/** Calls `listener` whenever the profile changes, in this tab or another. */
export function subscribeProfile(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/** The saved profile, or null while rendering on the server. */
export function useProfile(): Profile | null {
  return useSyncExternalStore(subscribeProfile, readProfile, () => null);
}

export function updateProfile(update: (profile: Profile) => Profile) {
  const before = readProfile();
  const current = load();
  cache = update(current);
  if (cache !== current) {
    const raw = JSON.stringify(cache);
    try {
      localStorage.setItem(KEY, raw);
      seen = raw;
    } catch {
      // Private mode or full storage: the choice lasts for this visit.
    }
  }
  if (cache !== before) notify();
}
