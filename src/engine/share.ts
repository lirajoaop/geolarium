import { heat } from "./distance";
import type { Round } from "./round";

/** Heat of a guess as one of five squares: 0 cold to 4 touching. */
export type HeatLevel = 0 | 1 | 2 | 3 | 4;
/** A shared square: a heat level, or 5 for the answer. */
export type ShareLevel = HeatLevel | 5;
export const TARGET_LEVEL = 5;

export function heatLevel(h: number): HeatLevel {
  if (h >= 1) return 4;
  if (h >= 0.7) return 3;
  if (h >= 0.45) return 2;
  if (h >= 0.2) return 1;
  return 0;
}

/** Emoji per level: blue (cold) to red (touching), green for the answer. */
const LEVEL_EMOJI = ["🟦", "🟪", "🟨", "🟧", "🟥", "🟩"] as const;

export function heatEmoji(h: number): string {
  return LEVEL_EMOJI[heatLevel(h)];
}

const ROW_LENGTH = 8;

/** The squares of a round, in play order, with no country names. */
export function shareLevels(round: Round, km: (a: string, b: string) => number): ShareLevel[] {
  return round.guesses.map((id) => {
    if (id === round.target) return TARGET_LEVEL;
    const d = km(id, round.target);
    return heatLevel(d === 0 ? 1 : heat(d));
  });
}

/** Squares as emoji rows of eight. */
export function levelsToGrid(levels: readonly ShareLevel[]): string {
  const squares = levels.map((l) => LEVEL_EMOJI[l]);
  const rows: string[] = [];
  for (let i = 0; i < squares.length; i += ROW_LENGTH) rows.push(squares.slice(i, i + ROW_LENGTH).join(""));
  return rows.join("\n");
}

/**
 * The emoji grid of a round, in play order, with no country names. Wrong
 * guesses take the colour of their distance to the target.
 */
export function shareGrid(round: Round, km: (a: string, b: string) => number): string {
  return levelsToGrid(shareLevels(round, km));
}
