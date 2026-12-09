import { FLAG_GUESS_LIMIT } from "./flag";
import { HOTCOLD_GUESS_LIMIT } from "./hotcold";
import { inOvertime, wonWithinLimit, type Round } from "./round";
import type { DailyMode } from "./types";

/**
 * Overtime: every daily mode has a guess limit that does not end the round.
 * Past it the player can take a hint, give up or keep guessing.
 */
export const GUESS_LIMIT: Record<DailyMode, number> = {
  hotcold: HOTCOLD_GUESS_LIMIT,
  flag: FLAG_GUESS_LIMIT,
  // Shape has no screen yet; it starts with Flag's limit.
  shape: FLAG_GUESS_LIMIT,
};

/** How a finished round ended: won within the limit, won in overtime, or given up. */
export type Outcome = "won" | "overtime" | "gaveUp";

/** The outcome of a finished round; null while it is still in play. */
export function roundOutcome(round: Round, limit: number): Outcome | null {
  if (round.status === "playing") return null;
  if (round.status === "lost") return "gaveUp";
  return wonWithinLimit(round, limit) ? "won" : "overtime";
}

/** Hints about the answer, always taken in this order, from the broadest. */
export const HINTS = ["region", "language", "currency", "initial"] as const;
export type Hint = (typeof HINTS)[number];

export function hintsTaken(round: Round): Hint[] {
  return HINTS.slice(0, round.hints);
}

/** Hints are a lifeline: only in overtime, and only while some are left. */
export function canTakeHint(round: Round, limit: number): boolean {
  return inOvertime(round, limit) && round.hints < HINTS.length;
}

/** Takes the next hint; the round is unchanged when none can be taken. */
export function takeHint(round: Round, limit: number): Round {
  return canTakeHint(round, limit) ? { ...round, hints: round.hints + 1 } : round;
}
