import type { Clue, HintFact, Round, RoundStatus } from "./round";

/**
 * Rounds of a daily challenge the server keeps the answer of. The client
 * never holds the target while the round is in play: it plays on the clues
 * the server sends with each guess, and learns the target when the round ends.
 */

/** The target of a round whose answer the server has not revealed. */
export const HIDDEN_TARGET = "";

export const isHidden = (round: Round): boolean => round.target === HIDDEN_TARGET;

/** What the server answers to a guess. */
export type GuessReply = {
  guess: string;
  km: number;
  bearing: number;
  correct: boolean;
  status: RoundStatus;
  target: string | null;
  hints: number;
};

/** A round as the server holds it. */
export type ServerState =
  | { status: "new" }
  | {
      status: RoundStatus;
      guesses: { guess: string; km: number; bearing: number }[];
      hints: HintFact[];
      target: string | null;
      /** The server saw only part of the round (the device played guesses before signing in). */
      unranked?: boolean;
    };

/** Once the answer is known, clues and hint facts are no longer needed: the round is as the sync stores it. */
function settled(round: Round): Round {
  if (isHidden(round)) return round;
  const rest = { ...round };
  delete rest.clues;
  delete rest.hintFacts;
  return rest;
}

/** The round after a guess the server answered. */
export function applyReply(round: Round, reply: GuessReply): Round {
  const known = round.guesses.includes(reply.guess);
  return settled({
    ...round,
    target: reply.target ?? round.target,
    guesses: known ? round.guesses : [...round.guesses, reply.guess],
    status: reply.status,
    // In play, a hint counts once its fact is here: one whose answer got lost is asked for again.
    // An anonymous player has no round on the server, which then reports no hints.
    hints: reply.status === "playing" ? round.hints : Math.max(round.hints, reply.hints),
    clues: { ...round.clues, [reply.guess]: { km: reply.km, bearing: reply.bearing } },
  });
}

/** The round after giving up: the server reveals the answer. */
export function applyGiveUp(round: Round, target: string): Round {
  return settled({ ...round, target, status: "lost" });
}

/** The round after the server gave its hints (all taken so far). */
export function applyHintFacts(round: Round, facts: readonly HintFact[]): Round {
  const longer = (round.hintFacts?.length ?? 0) > facts.length;
  return settled({
    ...round,
    hints: Math.max(round.hints, facts.length),
    hintFacts: longer ? round.hintFacts : [...facts],
  });
}

/**
 * The distance and bearing from a guess to the answer: computed when the
 * answer is known, else the server's clue.
 */
export function clueOf(
  round: Round,
  guess: string,
  km: (a: string, b: string) => number,
  bearing: (from: string, to: string) => number,
): Clue {
  if (!isHidden(round)) return { km: km(guess, round.target), bearing: bearing(guess, round.target) };
  const clue = round.clues?.[guess];
  if (!clue) throw new Error(`No clue for ${guess}`);
  return clue;
}

/** The round the server holds, or null when the player has not started it. */
export function roundFromState(state: ServerState): Round | null {
  if (state.status === "new") return null;
  const round: Round = {
    target: state.target ?? HIDDEN_TARGET,
    guesses: state.guesses.map((g) => g.guess),
    status: state.status,
    hints: state.hints.length,
    clues: Object.fromEntries(state.guesses.map((g) => [g.guess, { km: g.km, bearing: g.bearing }])),
    hintFacts: state.hints,
  };
  return settled(round);
}

/** True when the server holds only part of the round: this device has guesses the server never saw. */
export function isPartial(state: ServerState): boolean {
  return state.status !== "new" && state.unranked === true;
}

/** Both rounds' guesses and clues (this device's first), with the server's outcome. */
function merged(local: Round, server: Round): Round {
  const guesses = [...local.guesses, ...server.guesses.filter((g) => !local.guesses.includes(g))];
  const facts = (server.hintFacts?.length ?? 0) >= (local.hintFacts?.length ?? 0) ? server.hintFacts : local.hintFacts;
  return settled({
    target: server.target,
    guesses,
    status: server.status,
    hints: Math.max(local.hints, server.hints),
    clues: { ...server.clues, ...local.clues },
    ...(facts ? { hintFacts: facts } : {}),
  });
}

/**
 * Which round to keep when this device meets the server's: a finished round
 * wins over one in play (the server's first, if both ended), and between two
 * in play the one that has seen more guesses. A partial server round never
 * replaces the device's, nor does one in play when each has guesses the other
 * lacks: the two are merged, so no guess is lost.
 */
export function adoptServerRound(local: Round, server: Round, partial = false): Round {
  if (local.status !== "playing") return local;
  if (partial) return merged(local, server);
  if (server.status !== "playing") return server;
  const lacks = (round: Round, other: Round) => other.guesses.some((g) => !round.guesses.includes(g));
  if (lacks(server, local) && lacks(local, server)) return merged(local, server);
  return server.guesses.length > local.guesses.length ? server : local;
}
