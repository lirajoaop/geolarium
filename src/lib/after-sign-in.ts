import { useMemo, useSyncExternalStore } from "react";
import type { Daily } from "@/engine/dailies";

/** Where a signed-out player is taken back to after the sign-in. */
export type Destination = { invite: string } | { mode: Daily };

/** One place at a time, the latest, kept in this tab only. */
const KEY = "geolarium:after-sign-in";
const listeners = new Set<() => void>();

/** `seenBy`: the account signed in since the place was remembered. */
type Stored = Destination & { seenBy?: string };

function readText(): string | null {
  try {
    return sessionStorage.getItem(KEY);
  } catch {
    return null;
  }
}

function parse(text: string | null): Stored | null {
  try {
    const { invite, mode, seenBy } = JSON.parse(text ?? "null") ?? {};
    const rest = typeof seenBy === "string" ? { seenBy } : {};
    if (typeof invite === "string" && invite) return { invite, ...rest };
    if (mode === "path" || mode === "hotcold" || mode === "flag") return { mode, ...rest };
  } catch {
    // Something else under the key.
  }
  return null;
}

function write(stored: Stored | null) {
  try {
    if (stored) sessionStorage.setItem(KEY, JSON.stringify(stored));
    else sessionStorage.removeItem(KEY);
  } catch {
    // Storage blocked: the player finds the way there again.
  }
  listeners.forEach((l) => l());
}

export const rememberDestination = (destination: Destination) => write(destination);

export const forgetDestination = () => write(null);

function destinationIn(text: string | null): Destination | null {
  const stored = parse(text);
  if (!stored) return null;
  return "invite" in stored ? { invite: stored.invite } : { mode: stored.mode };
}

export const rememberedDestination = () => destinationIn(readText());

/** The destination as it changes, also for a page Next.js kept hidden meanwhile. */
export function useDestination(): Destination | null {
  const text = useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    readText,
    () => null,
  );
  return useMemo(() => destinationIn(text), [text]);
}

/** Forgets the destination once the signed-in player is there; opening any invite counts for an invite. */
export function reachDestination(place: "invite" | Daily) {
  const stored = parse(readText());
  if (stored && ("invite" in stored ? place === "invite" : place === stored.mode)) forgetDestination();
}

/** Marks the destination as seen by the account signing in, and drops one another account has seen. */
export function claimDestination(account: string) {
  const stored = parse(readText());
  if (!stored) return;
  if (stored.seenBy && stored.seenBy !== account) forgetDestination();
  else write({ ...stored, seenBy: account });
}
