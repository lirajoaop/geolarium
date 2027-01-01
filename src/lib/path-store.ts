"use client";

import { useEffect, useMemo, useSyncExternalStore } from "react";
import { claimPathDays, parsePathDays, type PathDays } from "@/engine/path-days";
import { claimPathSave, parsePathSave, type PathSave } from "@/engine/path-save";
import { localSave } from "./local-save";
import { readProgress, useProgress } from "./store";

/** The rounds of The Climb, kept in this browser: the free one in play and every daily one. They need no data of the game, so the lobby can read them. */
const free = localSave<PathSave | null>("geolarium:path", parsePathSave);
const daily = localSave<PathDays>("geolarium:climb-daily", parsePathDays);

/** The account of whoever plays here. The progress remembers it after a sign-out, so the same player coming back goes on. */
function useOwner(): string | undefined {
  const owner = useProgress()?.sync?.owner;
  useEffect(() => {
    if (!owner) return;
    // What was played before any sign-in is the first account's for good, not the next one's too.
    free.update((save) => (save?.owner ? save : claimPathSave(save, owner)));
    daily.update((days) => (days.owner ? days : claimPathDays(days, owner)));
  }, [owner]);
  return owner;
}

export const writePathSave = (save: PathSave) => free.update(() => save);

/** The saved free round of whoever plays here now, or null when there is none. */
export function usePathSave(): PathSave | null {
  const save = useSyncExternalStore(free.subscribe, free.read, () => null);
  const owner = useOwner();
  return useMemo(() => claimPathSave(save, owner), [save, owner]);
}

export const updatePathDays = (change: (days: PathDays) => PathDays) => daily.update((days) => change(claimPathDays(days, readProgress().sync?.owner)));

/** The daily climbs as they are now, for code outside React. */
export const readPathDays = (): PathDays => claimPathDays(daily.read(), readProgress().sync?.owner);

export const subscribePathDays = daily.subscribe;

/** The daily climbs of whoever plays here now, or null while rendering on the server. */
export function usePathDays(): PathDays | null {
  const days = useSyncExternalStore(daily.subscribe, daily.read, () => null);
  const owner = useOwner();
  return useMemo(() => days && claimPathDays(days, owner), [days, owner]);
}
