import { heat } from "./distance";
import type { Band, PathAnswer } from "./prompts";
import { overtimeGuesses, type Round } from "./round";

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

/** Rows of six: both guess limits (12 and 6) fill whole rows. */
const ROW_LENGTH = 6;
/** Starts the line of squares played in overtime. */
export const OVERTIME_MARK = "⏱️";

/** The squares of a round, in play order, with no country names. */
export function shareLevels(round: Round, km: (a: string, b: string) => number): ShareLevel[] {
  return round.guesses.map((id) => {
    if (id === round.target) return TARGET_LEVEL;
    const d = km(id, round.target);
    return heatLevel(d === 0 ? 1 : heat(d));
  });
}

/** Squares in rows of the shared grid's width. */
export function levelRows(levels: readonly ShareLevel[]): ShareLevel[][] {
  const result: ShareLevel[][] = [];
  for (let i = 0; i < levels.length; i += ROW_LENGTH) result.push(levels.slice(i, i + ROW_LENGTH));
  return result;
}

function rows(levels: readonly ShareLevel[]): string[] {
  const squares = levels.map((l) => LEVEL_EMOJI[l]);
  const result: string[] = [];
  for (let i = 0; i < squares.length; i += ROW_LENGTH) result.push(squares.slice(i, i + ROW_LENGTH).join(""));
  return result;
}

/**
 * Squares as emoji rows of six. Squares past the limit go on their own
 * line, starting with ⏱️.
 */
export function levelsToGrid(levels: readonly ShareLevel[], limit = Infinity): string {
  const overtime = rows(levels.slice(limit));
  if (overtime.length > 0) overtime[0] = `${OVERTIME_MARK} ${overtime[0]}`;
  return [...rows(levels.slice(0, limit)), ...overtime].join("\n");
}

/**
 * The emoji grid of a round, in play order, with no country names. Wrong
 * guesses take the colour of their distance to the target.
 */
export function shareGrid(round: Round, km: (a: string, b: string) => number, limit = Infinity): string {
  return levelsToGrid(shareLevels(round, km), limit);
}

/** The guess count as shared: "7/12" within the limit, "12/12 +4" in overtime, "X/12" given up. */
export function shareScore(round: Round, limit: number): string {
  if (round.status !== "won") return `X/${limit}`;
  const extra = overtimeGuesses(round, limit);
  return extra > 0 ? `${limit}/${limit} +${extra}` : `${round.guesses.length}/${limit}`;
}

/** An answer of the climb by how rare it was, in the colours games give to rarity: white, green, blue, purple and gold. */
const BAND_EMOJI: Record<Band, string> = { 1: "⬜", 2: "🟩", 3: "🟦", 4: "🟪", 5: "🟨" };
const MISS_EMOJI = "❌";

/** The answers of a climb in play order, one emoji each, with no country names. */
export function climbGrid(answers: readonly Pick<PathAnswer, "band">[]): string {
  return answers.map(({ band }) => (band ? BAND_EMOJI[band] : MISS_EMOJI)).join("");
}
