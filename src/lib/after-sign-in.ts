import type { DailyMode } from "@/engine/types";

/** Where a signed-out player is taken back to after the sign-in. */
export type Destination = { invite: string } | { mode: DailyMode };

/** One place at a time, the latest, kept in this tab only. */
const KEY = "geolarium:after-sign-in";

/** `seenBy`: the account signed in since the place was remembered. */
type Stored = Destination & { seenBy?: string };

function read(): Stored | null {
  try {
    const { invite, mode, seenBy } = JSON.parse(sessionStorage.getItem(KEY) ?? "null") ?? {};
    const rest = typeof seenBy === "string" ? { seenBy } : {};
    if (typeof invite === "string" && invite) return { invite, ...rest };
    if (mode === "hotcold" || mode === "flag") return { mode, ...rest };
  } catch {
    // Storage blocked, or something else under the key.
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
}

export const rememberDestination = (destination: Destination) => write(destination);

export const forgetDestination = () => write(null);

export function rememberedDestination(): Destination | null {
  const stored = read();
  if (!stored) return null;
  return "invite" in stored ? { invite: stored.invite } : { mode: stored.mode };
}

/** Forgets the destination once the signed-in player is there; opening any invite counts for an invite. */
export function reachDestination(place: "invite" | DailyMode) {
  const stored = read();
  if (stored && ("invite" in stored ? place === "invite" : place === stored.mode)) forgetDestination();
}

/** Marks the destination as seen by the account signing in, and drops one another account has seen. */
export function claimDestination(account: string) {
  const stored = read();
  if (!stored) return;
  if (stored.seenBy && stored.seenBy !== account) forgetDestination();
  else write({ ...stored, seenBy: account });
}
