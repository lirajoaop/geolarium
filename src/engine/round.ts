/**
 * One round of a guessing mode: a hidden target and the countries guessed so
 * far, in order. `maxGuesses` ends the round on the last allowed guess (Flag
 * today). A guess limit does not: past it the round goes into overtime and
 * play goes on (Hot/Cold, `HOTCOLD_GUESS_LIMIT`).
 */
export type RoundStatus = "playing" | "won" | "lost";

/** What the daily server says of a guess: the distance to the answer and the bearing towards it. */
export type Clue = { km: number; bearing: number };

/** A hint as the daily server gives it; the client names the codes in the player's language. */
export type HintFact = {
  kind: "region" | "language" | "currency" | "initial";
  subregion?: string;
  codes?: string[];
  initial?: { pt: string; en: string };
};

export type Round = {
  /** The answer; empty while the daily server keeps it (see `server-round.ts`). */
  target: string;
  guesses: string[];
  status: RoundStatus;
  /** Hints taken in overtime, in the order of `HINTS`. */
  hints: number;
  /** Clues the server gave for each guess, only while it still keeps the answer. */
  clues?: Record<string, Clue>;
  /** The hints' facts, only while it still keeps the answer. */
  hintFacts?: HintFact[];
};

export type GuessError = "repeated" | "finished";

export function newRound(target: string): Round {
  return { target, guesses: [], status: "playing", hints: 0 };
}

/** Adds a guess, ending the round on the target or on the last allowed guess. */
export function addGuess(
  round: Round,
  id: string,
  maxGuesses = Infinity,
): { round: Round } | { error: GuessError } {
  if (round.status !== "playing") return { error: "finished" };
  if (round.guesses.includes(id)) return { error: "repeated" };
  const guesses = [...round.guesses, id];
  const status = id === round.target ? "won" : guesses.length >= maxGuesses ? "lost" : "playing";
  return { round: { ...round, guesses, status } };
}

/** Ends the round without the answer, revealing it. */
export function giveUp(round: Round): Round {
  return round.status === "playing" ? { ...round, status: "lost" } : round;
}

export function wrongGuesses(round: Round): number {
  return round.guesses.filter((id) => id !== round.target).length;
}

/** True while nothing was played in the round: no guess, no hint, not given up. */
export function isUntouched(round: Round): boolean {
  return round.status === "playing" && round.guesses.length === 0 && round.hints === 0;
}

export function isFinished(round: Round): boolean {
  return round.status !== "playing";
}

/** True while a round is still in play after every guess within the limit. */
export function inOvertime(round: Round, limit: number): boolean {
  return round.status === "playing" && round.guesses.length >= limit;
}

/** Guesses played past the limit; 0 while within it. */
export function overtimeGuesses(round: Round, limit: number): number {
  return Math.max(0, round.guesses.length - limit);
}

/** Won on or before the last guess within the limit. */
export function wonWithinLimit(round: Round, limit: number): boolean {
  return round.status === "won" && round.guesses.length <= limit;
}
