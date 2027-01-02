import type { PathDay, PathDays } from "./path-days";
import type { PathAnswer } from "./prompts";

/** Test-only daily climbs, by day: the country and the band of each answer, none for a wrong one. */
export function climbs(days: Record<number, readonly (readonly [countryId: string, band: PathAnswer["band"]])[]>): PathDays {
  const day = (given: (typeof days)[number]): PathDay => ({
    prompts: ["a", "b", "c", "d", "e"],
    answers: given.map(([id]) => id),
    bands: given.map(([, band]) => band),
    flown: given.length,
  });
  return { version: 1, days: Object.fromEntries(Object.entries(days).map(([key, given]) => [key, day(given)])) };
}

/** Climbs finished on these days with every answer wrong. */
export const finished = (days: Iterable<number>): PathDays =>
  climbs(Object.fromEntries([...days].map((day) => [day, ["W1", "W2", "W3", "W4", "W5"].map((id) => [id, null] as const)])));
