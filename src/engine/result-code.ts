import { TARGET_LEVEL, type ShareLevel } from "./share";

export type SharedMode = "hotcold" | "flag";

/** A finished daily round as a share link carries it: no country, only squares. */
export type SharedResult = {
  mode: SharedMode;
  /** Public challenge number (#1 on the epoch day). */
  number: number;
  won: boolean;
  levels: ShareLevel[];
};

const MODE_CHAR: Record<SharedMode, string> = { hotcold: "h", flag: "f" };
const MAX_GUESSES: Record<SharedMode, number> = { hotcold: 99, flag: 6 };
const PATTERN = /^([hf])(\d{1,5})([wx])([0-5]{1,99})$/;

/**
 * Packs a result into a short URL segment, e.g. `h12w01245`: mode, challenge
 * number, won or lost, then one digit per guess. Long hot/cold games keep only
 * their last 99 squares, which always include the answer.
 */
export function encodeResult(result: SharedResult): string {
  const levels = result.levels.slice(-MAX_GUESSES[result.mode]);
  return `${MODE_CHAR[result.mode]}${result.number}${result.won ? "w" : "x"}${levels.join("")}`;
}

/** Reads a result code back; null when it is malformed or impossible. */
export function decodeResult(code: string): SharedResult | null {
  const match = PATTERN.exec(code);
  if (!match) return null;
  const mode: SharedMode = match[1] === "h" ? "hotcold" : "flag";
  const number = Number(match[2]);
  const won = match[3] === "w";
  const levels = [...match[4]].map(Number) as ShareLevel[];
  if (number < 1 || levels.length > MAX_GUESSES[mode]) return null;
  const answers = levels.filter((l) => l === TARGET_LEVEL).length;
  // A win ends on the answer and finds it once; a loss never finds it.
  if (won ? answers !== 1 || levels.at(-1) !== TARGET_LEVEL : answers !== 0) return null;
  // Flag rounds are only lost after every chance is spent.
  if (mode === "flag" && !won && levels.length !== MAX_GUESSES.flag) return null;
  return { mode, number, won, levels };
}
