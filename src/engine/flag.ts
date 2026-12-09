import { createRng, hashString, shuffle } from "./random";
import type { Round } from "./round";

/** The flag is split into a 3 × 2 grid of tiles. */
export const FLAG_COLUMNS = 3;
export const FLAG_ROWS = 2;
export const FLAG_TILES = FLAG_COLUMNS * FLAG_ROWS;
/** Guesses before overtime: each wrong one uncovers another tile. */
export const FLAG_GUESS_LIMIT = 6;

/**
 * The order tiles are uncovered in. Seeded by the day index, it is the same
 * for everyone on a given day; free play seeds it per round.
 */
export function revealOrder(seed: number | string): number[] {
  const tiles = Array.from({ length: FLAG_TILES }, (_, i) => i);
  return shuffle(tiles, createRng(hashString(`flag-tiles:${seed}`)));
}

/** Tiles showing: one to start, one more per wrong guess, all once the round ends. */
export function visibleTiles(order: readonly number[], round: Round): Set<number> {
  if (round.status !== "playing") return new Set(order);
  return new Set(order.slice(0, Math.min(order.length, 1 + round.guesses.length)));
}
