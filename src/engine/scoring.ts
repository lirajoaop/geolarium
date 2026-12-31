import { GUESS_LIMIT } from "./overtime";
import { SUMMIT_M } from "./prompts";
import type { Round } from "./round";
import type { DailyMode } from "./types";

/**
 * Points for a won round, on the same scale in every mode so that a future
 * ranking can add modes up fairly: 1000 for the first guess, 500 on the last
 * guess within the mode's limit, and at most 400 in overtime, never below 50.
 * Only the curve between 1000 and 500 differs, because a first guess means
 * different things: luck in Hot/Cold, knowing the flag in Flag.
 *
 * The daily server scores ranked rounds with the same rule
 * (`server/internal/daily/points.go`). A change here goes there too, and both
 * are tested against `server/internal/daily/testdata/points.json`.
 */
export const FIRST_GUESS_SCORE = 1000;
export const AT_LIMIT_SCORE = 500;
export const OVERTIME_SCORE = 400;
export const EXTRA_GUESS_COST = 25;
export const HINT_COST = 75;
export const MIN_WIN_SCORE = 50;

/**
 * Share of the drop from 1000 to 500 taken at `progress` (0 on the first
 * guess, 1 on the last one within the limit).
 */
const DROP: Record<DailyMode, (progress: number) => number> = {
  // Early Hot/Cold guesses explore the map: they cost little, the last ones cost most.
  hotcold: (p) => p ** 2,
  // Knowing the flag outright is rewarded: the first misses cost most (1000 · 0.5^p).
  flag: (p) => 2 * (1 - 0.5 ** p),
};

const roundToTen = (n: number) => Math.round(n / 10) * 10;

/** Points for a finished round in `mode`: 0 unless it was won. */
export function roundScore(round: Round, mode: DailyMode): number {
  if (round.status !== "won") return 0;
  const limit = GUESS_LIMIT[mode];
  const guesses = round.guesses.length;
  if (guesses > limit) {
    const extra = guesses - limit;
    return Math.max(MIN_WIN_SCORE, OVERTIME_SCORE - (extra - 1) * EXTRA_GUESS_COST - round.hints * HINT_COST);
  }
  const progress = limit > 1 ? (guesses - 1) / (limit - 1) : 0;
  return roundToTen(FIRST_GUESS_SCORE - (FIRST_GUESS_SCORE - AT_LIMIT_SCORE) * DROP[mode](progress));
}

/**
 * Points for a finished climb: the share of the way to the summit. The daily
 * server has the same rule (`Points` in `server/internal/daily/climb.go`), and
 * both are tested against `server/internal/daily/testdata/climb-points.json`.
 */
export const climbScore = (height: number): number => roundToTen((height / SUMMIT_M) * FIRST_GUESS_SCORE);
