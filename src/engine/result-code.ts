import { FLAG_GUESS_LIMIT } from "./flag";
import { GUESS_LIMIT, type Outcome } from "./overtime";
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
/** Most squares a code carries: rounds can run long in overtime. */
const MAX_SQUARES = 99;
const PATTERN = /^([hf])(\d{1,5})([wx])([0-5]{1,99})$/;

/**
 * Packs a result into a short URL segment, e.g. `h12w01245`: mode, challenge
 * number, won or lost, then one digit per guess. Long games keep only their
 * last 99 squares, which always include the answer.
 */
export function encodeResult(result: SharedResult): string {
  const levels = result.levels.slice(-MAX_SQUARES);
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
  if (number < 1 || levels.length > MAX_SQUARES) return null;
  const answers = levels.filter((l) => l === TARGET_LEVEL).length;
  // A win ends on the answer and finds it once; a loss never finds it.
  if (won ? answers !== 1 || levels.at(-1) !== TARGET_LEVEL : answers !== 0) return null;
  // Flag can only be given up in overtime.
  if (mode === "flag" && !won && levels.length < FLAG_GUESS_LIMIT) return null;
  return { mode, number, won, levels };
}

/**
 * A shared result split at its mode's guess limit. The code carries squares
 * only, so hints are not part of it.
 */
export function splitShared(result: SharedResult): { outcome: Outcome; within: ShareLevel[]; overtime: ShareLevel[] } {
  const limit = GUESS_LIMIT[result.mode];
  const overtime = result.levels.slice(limit);
  const outcome: Outcome = !result.won ? "gaveUp" : overtime.length > 0 ? "overtime" : "won";
  return { outcome, within: result.levels.slice(0, limit), overtime };
}
