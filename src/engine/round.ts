/**
 * One round of a guessing mode: a hidden target and the countries guessed so
 * far, in order. `maxGuesses` ends the round on the last allowed guess (Flag
 * today). A guess limit does not: past it the round goes into overtime and
 * play goes on (Hot/Cold, `HOTCOLD_GUESS_LIMIT`).
 */
export type RoundStatus = "playing" | "won" | "lost";

export type Round = {
  target: string;
  guesses: string[];
  status: RoundStatus;
  /** Hints taken in overtime, in the order of `HINTS`. */
  hints: number;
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
