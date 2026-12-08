/**
 * One round of a guessing mode: a hidden target and the countries guessed so
 * far, in order. Hot/Cold has no guess limit; Flag gives up after a few.
 */
export type RoundStatus = "playing" | "won" | "lost";

export type Round = {
  target: string;
  guesses: string[];
  status: RoundStatus;
};

export type GuessError = "repeated" | "finished";

export function newRound(target: string): Round {
  return { target, guesses: [], status: "playing" };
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
