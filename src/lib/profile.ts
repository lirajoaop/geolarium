"use client";

import { useSyncExternalStore } from "react";
import { cleanNickname } from "@/engine/nickname";
import { isTitleId, type TitleId } from "@/engine/titles";

/**
 * Choices the player makes on the profile, and what the unlock notice has
 * already shown. Kept apart from the progress: none of it is game history.
 */
const KEY = "geolarium:profile";

/** How Portuguese titles are written; neutral uses a slash ("Conhecedor/a"). */
export type Gender = "neutral" | "f" | "m";
export const GENDERS: readonly Gender[] = ["neutral", "f", "m"];

export type Profile = {
  /** What the player is called on their own pages, if they chose a name. */
  nickname: string | null;
  gender: Gender;
  /** The title in use, shown on the lobby, atlas and profile, if the player picked one. */
  title: TitleId | null;
  /** Titles and level the unlock notice has shown; null before its first look. */
  seen: { titles: TitleId[]; level: number } | null;
};

const EMPTY: Profile = { nickname: null, gender: "neutral", title: null, seen: null };
const listeners = new Set<() => void>();
let cache: Profile | null = null;

function parse(raw: unknown): Profile {
  if (typeof raw !== "object" || raw === null) return EMPTY;
  const v = raw as Record<string, unknown>;
  const seen = v.seen as Record<string, unknown> | null | undefined;
  return {
    nickname: typeof v.nickname === "string" ? cleanNickname(v.nickname) : null,
    gender: GENDERS.includes(v.gender as Gender) ? (v.gender as Gender) : "neutral",
    title: isTitleId(v.title) ? v.title : null,
    seen:
      seen && Array.isArray(seen.titles) && Number.isInteger(seen.level)
        ? { titles: seen.titles.filter(isTitleId), level: seen.level as number }
        : null,
  };
}

function read(): Profile {
  if (cache) return cache;
  try {
    cache = parse(JSON.parse(localStorage.getItem(KEY) ?? "null"));
  } catch {
    cache = EMPTY;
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

/** The saved profile, or null while rendering on the server. */
export function useProfile(): Profile | null {
  return useSyncExternalStore(subscribe, read, () => null);
}

export function updateProfile(update: (profile: Profile) => Profile) {
  cache = update(read());
  try {
    localStorage.setItem(KEY, JSON.stringify(cache));
  } catch {
    // Private mode or full storage: the choice lasts for this visit.
  }
  listeners.forEach((listener) => listener());
}
