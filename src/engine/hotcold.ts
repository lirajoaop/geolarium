import { heat } from "./distance";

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
