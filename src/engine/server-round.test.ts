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
  isPartial,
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

  it("takes the server's hint count when the round ends", () => {
    const won = reply({ guess: "BRA", km: 0, bearing: 0, correct: true, status: "won", target: "BRA", hints: 2 });
    expect(applyReply(newRound(HIDDEN_TARGET), won).hints).toBe(2);
  });

  it("does not count a hint it was never told while in play, so it can ask for it again", () => {
    const facts = [{ kind: "region" as const, subregion: "South America" }];
    const guessed = applyReply(newRound(HIDDEN_TARGET), reply({ hints: 1 }));
    expect(guessed.hints).toBe(0);
    expect(applyHintFacts(guessed, facts)).toMatchObject({ hints: 1, hintFacts: facts });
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

describe("applyHintFacts when the server counts fewer hints", () => {
  it("never takes back a hint the device already holds", () => {
    const two = [
      { kind: "region" as const, subregion: "A" },
      { kind: "initial" as const, initial: { pt: "B", en: "B" } },
    ];
    const held = applyHintFacts(newRound(HIDDEN_TARGET), two);
    const after = applyHintFacts(held, [two[0]]);
    expect(after.hints).toBe(2);
    expect(after.hintFacts).toEqual(two);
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

  it("merges two rounds in play when each has guesses the other lacks", () => {
    const local = applyReply(newRound(HIDDEN_TARGET), reply({ guess: "URY", km: 5 }));
    const kept = adoptServerRound(local, server);
    expect(kept.guesses).toEqual(["URY", "ARG", "CHL"]);
    expect(Object.keys(kept.clues ?? {}).sort()).toEqual(["ARG", "CHL", "URY"]);
    expect(kept.status).toBe("playing");
  });
});

describe("adoptServerRound with a partial server round", () => {
  const local = [
    ["ARG", 1],
    ["CHL", 3],
    ["URY", 5],
  ].reduce(
    (round, [guess, km]) => applyReply(round, reply({ guess: guess as string, km: km as number })),
    newRound(HIDDEN_TARGET),
  );

  it("knows a partial state", () => {
    expect(isPartial({ status: "new" })).toBe(false);
    expect(isPartial({ status: "playing", guesses: [], hints: [], target: null })).toBe(false);
    expect(isPartial({ status: "playing", guesses: [], hints: [], target: null, unranked: true })).toBe(true);
  });

  it("keeps the guesses the server never saw when it has ended the round", () => {
    const server = roundFromState({
      status: "won",
      guesses: [{ guess: "BRA", km: 0, bearing: 0 }],
      hints: [],
      target: "BRA",
      unranked: true,
    })!;
    const kept = adoptServerRound(local, server, true);
    expect(kept.guesses).toEqual(["ARG", "CHL", "URY", "BRA"]);
    expect(kept.status).toBe("won");
    expect(kept.target).toBe("BRA");
    expect(kept.clues).toBeUndefined();
  });

  it("merges clues while both are in play", () => {
    const server = roundFromState({
      status: "playing",
      guesses: [{ guess: "PER", km: 9, bearing: 1 }],
      hints: [],
      target: null,
      unranked: true,
    })!;
    const kept = adoptServerRound(local, server, true);
    expect(kept.guesses).toEqual(["ARG", "CHL", "URY", "PER"]);
    expect(Object.keys(kept.clues ?? {}).sort()).toEqual(["ARG", "CHL", "PER", "URY"]);
    expect(kept.status).toBe("playing");
  });

  it("still leaves a finished local round alone", () => {
    const done = { target: "BRA", guesses: ["BRA"], status: "won" as const, hints: 0 };
    expect(adoptServerRound(done, local, true)).toBe(done);
  });
});
