import { isDayOver, type PathDays } from "./path-days";
import type { Progress } from "./progress";
import { GUESS_MODES } from "./streak";

/** The challenges of each day, the main one first. */
export const DAILIES = ["path", ...GUESS_MODES] as const;
export type Daily = (typeof DAILIES)[number];

/** The challenges of a day still to be finished, in order. */
export function openDailies(progress: Progress, climbs: PathDays, day: number): Daily[] {
  return DAILIES.filter((daily) => {
    if (daily === "path") return !climbs.days[day] || !isDayOver(climbs.days[day]);
    return (progress.daily[daily][day]?.status ?? "playing") === "playing";
  });
}
