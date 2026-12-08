import { describe, expect, it } from "vitest";
import { addGuess, giveUp, newRound, wrongGuesses, type Round } from "./round";

function play(round: Round, ids: string[], max?: number): Round {
  return ids.reduce((r, id) => {
    const result = addGuess(r, id, max);
    if ("error" in result) throw new Error(result.error);
    return result.round;
  }, round);
}

describe("addGuess", () => {
  it("keeps playing on a wrong guess and wins on the target", () => {
    const round = play(newRound("BRA"), ["ARG", "PER"]);
    expect(round.status).toBe("playing");
    expect(play(round, ["BRA"]).status).toBe("won");
  });

  it("rejects a repeated guess", () => {
    expect(addGuess(play(newRound("BRA"), ["ARG"]), "ARG")).toEqual({ error: "repeated" });
  });

  it("rejects guesses after the round ends", () => {
    expect(addGuess(play(newRound("BRA"), ["BRA"]), "ARG")).toEqual({ error: "finished" });
  });

  it("loses on the last allowed wrong guess", () => {
    expect(play(newRound("BRA"), ["ARG", "PER"], 2).status).toBe("lost");
  });

  it("still wins when the last allowed guess is right", () => {
    expect(play(newRound("BRA"), ["ARG", "BRA"], 2).status).toBe("won");
  });
});

describe("giveUp and wrongGuesses", () => {
  it("loses a round in progress and leaves a finished one alone", () => {
    expect(giveUp(newRound("BRA")).status).toBe("lost");
    expect(giveUp(play(newRound("BRA"), ["BRA"])).status).toBe("won");
  });

  it("counts every guess but the target", () => {
    expect(wrongGuesses(play(newRound("BRA"), ["ARG", "PER", "BRA"]))).toBe(2);
  });
});
