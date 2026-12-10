import { heat } from "./distance";

/**
 * Guesses a Hot/Cold round gets before overtime. Chosen with
 * `scripts/simulate-hotcold-limit.mts`: a good player, who hops from the
 * warmest guess so far and reads its distance within ±25%, needs 9 guesses at
 * the median and wins within 12 in about 75% of rounds (within 10, only 64%).
 */
export const HOTCOLD_GUESS_LIMIT = 12;

export type RankedGuess = { id: string; km: number; heat: number; order: number };

/**
 * Guesses with their distance to the target, closest first (ties keep the
 * order they were played in), as the Hot/Cold list shows them.
 */
export function rankGuesses(
  guesses: readonly string[],
  target: string,
  km: (a: string, b: string) => number,
): RankedGuess[] {
  return guesses
    .map((id, order) => {
      const d = km(id, target);
      return { id, km: d, heat: id === target ? 1 : heat(d), order };
    })
    .sort((a, b) => a.km - b.km || Number(b.id === target) - Number(a.id === target) || a.order - b.order);
}

/** How a guess feels, from the coldest word to touching the target's border. */
export type Temperature = "freezing" | "cold" | "lukewarm" | "hot" | "boiling" | "border";

/**
 * The word for a wrong guess's distance. A neighbour (0 km) is "border": as
 * warm as it gets, but only the target itself wins the round.
 */
export function temperature(km: number): Temperature {
  if (km <= 0) return "border";
  const h = heat(km);
  if (h > 0.85) return "boiling";
  if (h > 0.7) return "hot";
  if (h > 0.5) return "lukewarm";
  if (h > 0.25) return "cold";
  return "freezing";
}

/** Height of the round's balloon, 1 high in the sky to 0 landed: it sinks as guesses warm and lands only on the target. */
export function balloonAltitude(guess: string, target: string, km: (a: string, b: string) => number): number {
  if (guess === target) return 0;
  return 1 - heat(km(guess, target)) * 0.92;
}

/** What the latest guess did: found the target, beat the warmest guess so far, came in colder than the one before, or neither. */
export type Trend = "found" | "warmer" | "colder" | null;

export function latestTrend(
  guesses: readonly string[],
  target: string,
  km: (a: string, b: string) => number,
): Trend {
  const last = guesses.at(-1);
  if (last === undefined) return null;
  if (last === target) return "found";
  if (guesses.length < 2) return null;
  const now = km(last, target);
  const before = guesses.slice(0, -1).map((id) => km(id, target));
  if (now < Math.min(...before)) return "warmer";
  if (now > before[before.length - 1]) return "colder";
  return null;
}
