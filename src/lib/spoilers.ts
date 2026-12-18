import { dailyTargets } from "@/engine/free-play";
import { SERVER_DAILY } from "./daily-api";
import { countryIds } from "./game-data";

const NONE: ReadonlySet<string> = new Set();

/**
 * Countries the free modes and the atlas must not draw today, so they can't
 * show the answer of a daily challenge. Only a browser that derives the daily
 * itself knows them: with the daily server the answer is not here to avoid.
 */
export function spoilers(today: number): ReadonlySet<string> {
  return SERVER_DAILY ? NONE : dailyTargets(countryIds, today);
}
