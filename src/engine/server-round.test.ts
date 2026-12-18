import { describe, expect, it } from "vitest";
import { newRound } from "./round";
import {
  applyGiveUp,
  applyHintFacts,
  applyReply,
  clueOf,
  HIDDEN_TARGET,
  isHidden,
  roundFromState,
  adoptServerRound,
  type GuessReply,
} from "./server-round";

const reply = (over: Partial<GuessReply> = {}): GuessReply => ({
  guess: "ARG",
  km: 1200,
  bearing: 45,
  correct: false,
  status: "playing",
  target: null,
  hints: 0,
  ...over,
});

describe("a round whose answer the server keeps", () => {
  it("starts hidden, with no clues", () => {
    const round = newRound(HIDDEN_TARGET);
    expect(isHidden(round)).toBe(true);
    expect(newRound("BRA")).not.toSatisfy(isHidden);
  });

  it("keeps the clues of each guess and stays hidden while playing", () => {
    const round = applyReply(newRound(HIDDEN_TARGET), reply());
    expect(round.guesses).toEqual(["ARG"]);
    expect(round.status).toBe("playing");
    expect(round.clues).toEqual({ ARG: { km: 1200, bearing: 45 } });
    expect(isHidden(round)).toBe(true);
  });

  it("learns the answer on a win, and drops the clues it no longer needs", () => {
    const hidden = applyReply(newRound(HIDDEN_TARGET), reply());
    const won = applyReply(hidden, reply({ guess: "BRA", km: 0, bearing: 0, correct: true, status: "won", target: "BRA" }));
    expect(won).toEqual({ target: "BRA", guesses: ["ARG", "BRA"], status: "won", hints: 0 });
  });

  it("does not add the same guess twice", () => {
    const once = applyReply(newRound(HIDDEN_TARGET), reply());
    expect(applyReply(once, reply()).guesses).toEqual(["ARG"]);
  });

  it("takes the server's hint count", () => {
    expect(applyReply(newRound(HIDDEN_TARGET), reply({ hints: 2 })).hints).toBe(2);
  });

  // The server keeps no round for an anonymous player, so it always says 0 hints.
  it("never forgets hints the player took", () => {
    const hinted = { ...newRound(HIDDEN_TARGET), hints: 2 };
    expect(applyReply(hinted, reply({ hints: 0 })).hints).toBe(2);
  });

  it("gives up to the answer the server reveals", () => {
    const hidden = applyReply(newRound(HIDDEN_TARGET), reply());
    expect(applyGiveUp(hidden, "BRA")).toEqual({ target: "BRA", guesses: ["ARG"], status: "lost", hints: 0 });
  });

  it("keeps the hint facts while playing and drops them at the end", () => {
    const facts = [{ kind: "region" as const, subregion: "South America" }];
    const hinted = applyHintFacts(applyReply(newRound(HIDDEN_TARGET), reply()), facts);
    expect(hinted.hintFacts).toEqual(facts);
    expect(hinted.hints).toBe(1);
    const lost = applyGiveUp(hinted, "BRA");
    expect(lost.hintFacts).toBeUndefined();
    expect(lost.hints).toBe(1);
  });
});

describe("clueOf", () => {
  const km = (a: string, b: string) => (a === b ? 0 : 999);
  const bearing = () => 90;

  it("reads the server's clue while the answer is hidden", () => {
    const round = applyReply(newRound(HIDDEN_TARGET), reply());
    expect(clueOf(round, "ARG", km, bearing)).toEqual({ km: 1200, bearing: 45 });
  });

  it("computes it from the answer when it is known", () => {
    const round = { ...newRound("BRA"), guesses: ["ARG"] };
    expect(clueOf(round, "ARG", km, bearing)).toEqual({ km: 999, bearing: 90 });
  });

  it("prefers the answer once it is known", () => {
    const round = { ...newRound("BRA"), guesses: ["ARG"], clues: { ARG: { km: 1, bearing: 1 } } };
    expect(clueOf(round, "ARG", km, bearing).km).toBe(999);
  });
});

describe("the server's state of a round", () => {
  it("is nothing for a round not started", () => {
    expect(roundFromState({ status: "new" })).toBeNull();
  });

  it("rebuilds a round in play", () => {
    const round = roundFromState({
      status: "playing",
      guesses: [{ guess: "ARG", km: 1, bearing: 2 }],
      hints: [{ kind: "region", subregion: "X" }],
      target: null,
    });
    expect(round).toEqual({
      target: HIDDEN_TARGET,
      guesses: ["ARG"],
      status: "playing",
      hints: 1,
      clues: { ARG: { km: 1, bearing: 2 } },
      hintFacts: [{ kind: "region", subregion: "X" }],
    });
  });

  it("rebuilds a finished round without clues", () => {
    const round = roundFromState({ status: "won", guesses: [{ guess: "BRA", km: 0, bearing: 0 }], hints: [], target: "BRA" });
    expect(round).toEqual({ target: "BRA", guesses: ["BRA"], status: "won", hints: 0 });
  });
});

describe("adoptServerRound", () => {
  const server = roundFromState({
    status: "playing",
    guesses: [
      { guess: "ARG", km: 1, bearing: 2 },
      { guess: "CHL", km: 3, bearing: 4 },
    ],
    hints: [],
    target: null,
  })!;

  it("takes the server's round when it has seen more", () => {
    expect(adoptServerRound(applyReply(newRound(HIDDEN_TARGET), reply()), server)).toBe(server);
  });

  it("keeps a finished local round", () => {
    const done = { target: "BRA", guesses: ["BRA"], status: "won" as const, hints: 0 };
    expect(adoptServerRound(done, server)).toBe(done);
  });

  it("takes a finished server round over one in play", () => {
    const done = { target: "BRA", guesses: ["ARG", "BRA"], status: "won" as const, hints: 0 };
    expect(adoptServerRound(server, done)).toBe(done);
  });

  it("keeps the local round when the server has seen less", () => {
    const local = { ...server, guesses: [...server.guesses, "URY"], clues: { ...server.clues, URY: { km: 5, bearing: 6 } } };
    expect(adoptServerRound(local, server)).toBe(local);
  });
});
