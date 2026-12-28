/** Border-to-border distances. Each pair is kept once: row by row, each country with those after it. */
export type DistanceMatrix = { ids: string[]; km: number[] };

/** Farthest border-to-border distance that still shows any warmth. */
export const MAX_HEAT_KM = 15_000;

export function createDistanceLookup(matrix: DistanceMatrix) {
  const n = matrix.ids.length;
  const index = new Map(matrix.ids.map((id, i) => [id, i]));
  return (a: string, b: string): number => {
    const i = index.get(a);
    const j = index.get(b);
    if (i === undefined || j === undefined) throw new Error(`Unknown country: ${a} or ${b}`);
    if (i === j) return 0;
    const [row, column] = i < j ? [i, j] : [j, i];
    // The rows before this one hold n - 1, n - 2... distances.
    return matrix.km[(row * (2 * n - row - 1)) / 2 + column - row - 1];
  };
}

/**
 * Heat of a guess from 0 (cold) to 1 (touching the target). The square root
 * spreads the warm end so nearby guesses are easier to tell apart.
 */
export function heat(km: number): number {
  return 1 - Math.sqrt(Math.min(km, MAX_HEAT_KM) / MAX_HEAT_KM);
}
