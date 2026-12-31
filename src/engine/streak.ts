import { climbedDays, type PathDays } from "./path-days";
import { longestRun, runUpTo, wonDays, type Progress } from "./progress";
import type { DailyMode } from "./types";

/** The daily modes whose rounds are in the progress. */
export const GUESS_MODES = ["hotcold", "flag"] as const satisfies readonly DailyMode[];

export type Streak = { current: number; best: number; perfect: number };

/**
 * Days in a row with a daily challenge won or the daily climb finished. The
 * perfect ones had a win within the limit or a climb with five right answers.
 */
export function playerStreak(progress: Progress, climbs: PathDays, today: number): Streak {
  const days = new Set([...wonDays(progress, GUESS_MODES, "won"), ...climbedDays(climbs)]);
  const perfect = new Set([...wonDays(progress, GUESS_MODES, "perfect"), ...climbedDays(climbs, true)]);
  return { current: runUpTo(days, today), best: longestRun(days), perfect: runUpTo(perfect, today) };
}
