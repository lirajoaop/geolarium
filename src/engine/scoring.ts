export const BASE_SCORE = 1000;
export const WRONG_GUESS_COST = 100;
export const HINT_COST = 150;

/** Points for a solved round; never negative. */
export function roundScore(wrongGuesses: number, hintsUsed: number): number {
  return Math.max(0, BASE_SCORE - wrongGuesses * WRONG_GUESS_COST - hintsUsed * HINT_COST);
}
