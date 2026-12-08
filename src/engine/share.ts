import { heat } from "./distance";
import type { Round } from "./round";

/** One square per guess: blue (cold) to red (touching), green for the answer. */
export function heatEmoji(h: number): string {
  if (h >= 1) return "🟥";
  if (h >= 0.7) return "🟧";
  if (h >= 0.45) return "🟨";
  if (h >= 0.2) return "🟪";
  return "🟦";
}

const TARGET_EMOJI = "🟩";
const ROW_LENGTH = 8;

/**
 * The emoji grid of a round, in play order, with no country names. Wrong
 * guesses take the colour of their distance to the target.
 */
export function shareGrid(round: Round, km: (a: string, b: string) => number): string {
  const squares = round.guesses.map((id) =>
    id === round.target ? TARGET_EMOJI : heatEmoji(km(id, round.target) === 0 ? 1 : heat(km(id, round.target))),
  );
  const rows: string[] = [];
  for (let i = 0; i < squares.length; i += ROW_LENGTH) rows.push(squares.slice(i, i + ROW_LENGTH).join(""));
  return rows.join("\n");
}
