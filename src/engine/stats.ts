import { GUESS_LIMIT, roundOutcome } from "./overtime";
import { bestStreak, currentStreak, type Progress } from "./progress";
import type { DailyMode } from "./types";

/** A mode's finished daily rounds, summed up for the stats panel. */
export type DailyStats = {
  played: number;
  /** Wins of any kind: within the limit or in overtime. */
  won: number;
  /** Share of played rounds won, 0 to 100, rounded; null before the first round. */
  winRate: number | null;
  /** `distribution[i]`: rounds won within the limit on guess i + 1. */
  distribution: number[];
  overtime: number;
  gaveUp: number;
  /** Mean guesses over won rounds, one decimal; null before the first win. */
  averageGuesses: number | null;
  currentStreak: number;
  bestStreak: number;
};

/** Stats of one daily mode up to `today`; the free mode never counts. */
export function dailyStats(progress: Progress, mode: DailyMode, today: number): DailyStats {
  const limit = GUESS_LIMIT[mode];
  const distribution: number[] = Array.from({ length: limit }, () => 0);
  let overtime = 0;
  let gaveUp = 0;
  let wonGuesses = 0;
  for (const round of Object.values(progress.daily[mode])) {
    const outcome = roundOutcome(round, limit);
    if (outcome === "won") distribution[round.guesses.length - 1]++;
    else if (outcome === "overtime") overtime++;
    else if (outcome === "gaveUp") gaveUp++;
    if (outcome === "won" || outcome === "overtime") wonGuesses += round.guesses.length;
  }
  const won = distribution.reduce((a, b) => a + b, 0) + overtime;
  const played = won + gaveUp;
  return {
    played,
    won,
    winRate: played ? Math.round((won / played) * 100) : null,
    distribution,
    overtime,
    gaveUp,
    averageGuesses: won ? Math.round((wonGuesses / won) * 10) / 10 : null,
    currentStreak: currentStreak(progress, [mode], today),
    bestStreak: bestStreak(progress, [mode]),
  };
}
