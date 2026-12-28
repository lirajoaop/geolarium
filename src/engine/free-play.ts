import { dailyCountryId } from "./daily";
import type { Stamp } from "./events";
import { appendEvent, isRound, roundEvent, withHints, type Progress } from "./progress";
import { newRound, type Round } from "./round";
import type { DailyMode } from "./types";

/**
 * Free play: as many rounds as the player wants, each on a random country.
 * A finished round gets the same Leitner review as a daily one, so it feeds
 * the atlas and practice, but it is never saved as a daily round: streaks,
 * mode stats and the ranking don't see it.
 */

/** Modes free play can be played in. */
export const FREE_MODES = ["hotcold", "flag"] as const satisfies readonly DailyMode[];
export type FreeMode = (typeof FREE_MODES)[number];

/** A country just played stays out of the draw for this many rounds. */
export const FREE_RECENT = 30;

/** Today's daily country of every mode: free play never draws them, so it can't spoil a challenge. */
export function dailyTargets(ids: readonly string[], today: number): Set<string> {
  return new Set(FREE_MODES.map((mode) => dailyCountryId(ids, mode, today)));
}

/**
 * A random country for the next round: never one of `spoilers` (today's daily
 * targets, when the browser knows them) and, while others are left, none of
 * the recent ones.
 */
export function pickFreeTarget(
  ids: readonly string[],
  spoilers: ReadonlySet<string>,
  recent: readonly string[],
  rng: () => number,
): string {
  const allowed = ids.filter((id) => !spoilers.has(id));
  const fresh = allowed.filter((id) => !recent.includes(id));
  const pool = fresh.length ? fresh : allowed.length ? allowed : ids;
  return pool[Math.floor(rng() * pool.length)];
}

/** A run of free rounds in one sitting, with the tally shown to the player. */
export type FreeSession = {
  mode: FreeMode;
  round: Round;
  /** Seeds the order the flag tiles are uncovered in. */
  seed: number;
  /** Targets drawn so far, latest last, at most `FREE_RECENT`. */
  recent: string[];
  played: number;
  won: number;
  /** The account it belongs to; absent while no account has signed in on this device. */
  owner?: string;
};

/**
 * Starts the next round in the given mode, on a fresh random country. An
 * unfinished round is dropped without a review or a place in the tally.
 */
export function nextFreeRound(
  session: FreeSession | null,
  mode: FreeMode,
  ids: readonly string[],
  spoilers: ReadonlySet<string>,
  rng: () => number,
): FreeSession {
  const recent = session?.recent ?? [];
  const target = pickFreeTarget(ids, spoilers, recent, rng);
  return {
    mode,
    round: newRound(target),
    seed: Math.floor(rng() * 2 ** 32),
    recent: [...recent, target].slice(-FREE_RECENT),
    played: session?.played ?? 0,
    won: session?.won ?? 0,
    owner: session?.owner,
  };
}

/**
 * The session as `owner` plays on. One begun before any sign-in joins the
 * account; one of another account is over, and a new one starts in its mode.
 */
export function claimFreeSession(
  session: FreeSession,
  owner: string | undefined,
  ids: readonly string[],
  spoilers: ReadonlySet<string>,
  rng: () => number,
): FreeSession {
  if (!owner || session.owner === owner) return session;
  return { ...(session.owner ? nextFreeRound(null, session.mode, ids, spoilers, rng) : session), owner };
}

/** Replaces the round in play; when it has just ended, it counts in the tally. */
export function updateFreeRound(session: FreeSession, round: Round): FreeSession {
  const justEnded = session.round.status === "playing" && round.status !== "playing";
  return {
    ...session,
    round,
    played: session.played + (justEnded ? 1 : 0),
    won: session.won + (justEnded && round.status === "won" ? 1 : 0),
  };
}

/** Logs the answer of a finished free round; the daily rounds stay as they are. */
export function saveFreeRound(progress: Progress, mode: FreeMode, round: Round, today: number, stamp: Stamp): Progress {
  if (round.status === "playing") return progress;
  return appendEvent(progress, roundEvent(mode, round, today, "free", stamp));
}

const isCount = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0;

/**
 * Reads a saved session back, or null if it is missing or malformed. A round
 * whose country is one of the `spoilers` is dropped too.
 */
export function parseFreeSession(raw: unknown, ids: readonly string[], spoilers: ReadonlySet<string>): FreeSession | null {
  if (typeof raw !== "object" || raw === null) return null;
  const s = raw as Record<string, unknown>;
  if (
    !FREE_MODES.includes(s.mode as FreeMode) ||
    !isRound(s.round) ||
    !ids.includes(s.round.target) ||
    spoilers.has(s.round.target) ||
    !isCount(s.seed) ||
    !Array.isArray(s.recent) ||
    !s.recent.every((id) => typeof id === "string") ||
    !isCount(s.played) ||
    !isCount(s.won) ||
    (s.owner !== undefined && typeof s.owner !== "string")
  ) {
    return null;
  }
  return {
    mode: s.mode as FreeMode,
    round: withHints(s.round),
    seed: s.seed,
    recent: (s.recent as string[]).slice(-FREE_RECENT),
    played: s.played,
    won: Math.min(s.won, s.played),
    owner: s.owner as string | undefined,
  };
}
