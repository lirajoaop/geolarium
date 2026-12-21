import { describe, expect, it } from "vitest";
import {
  addGuess,
  giveUp,
  inOvertime,
  isUntouched,
  newRound,
  overtimeGuesses,
  wonWithinLimit,
  wrongGuesses,
  type Round,
} from "./round";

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

describe("isUntouched", () => {
  it("is true only before any guess, hint or surrender", () => {
    const fresh = newRound("BRA");
    expect(isUntouched(fresh)).toBe(true);
    expect(isUntouched(play(fresh, ["ARG"]))).toBe(false);
    expect(isUntouched({ ...fresh, hints: 1 })).toBe(false);
    expect(isUntouched(giveUp(fresh))).toBe(false);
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

describe("overtime", () => {
  const limit = 3;

  it("starts once every guess within the limit is played and the round goes on", () => {
    const atLimit = play(newRound("BRA"), ["JPN", "PRT", "MAR"]);
    expect(inOvertime(play(newRound("BRA"), ["JPN", "PRT"]), limit)).toBe(false);
    expect(atLimit.status).toBe("playing");
    expect(inOvertime(atLimit, limit)).toBe(true);
    expect(overtimeGuesses(atLimit, limit)).toBe(0);
  });

  it("counts the guesses past the limit", () => {
    const round = play(newRound("BRA"), ["JPN", "PRT", "MAR", "SEN", "ARG"]);
    expect(overtimeGuesses(round, limit)).toBe(2);
    expect(overtimeGuesses(play(newRound("BRA"), ["JPN"]), limit)).toBe(0);
  });

  it("tells a win within the limit from a win in overtime", () => {
    expect(wonWithinLimit(play(newRound("BRA"), ["JPN", "PRT", "BRA"]), limit)).toBe(true);
    const late = play(newRound("BRA"), ["JPN", "PRT", "MAR", "BRA"]);
    expect(late.status).toBe("won");
    expect(wonWithinLimit(late, limit)).toBe(false);
    expect(inOvertime(late, limit)).toBe(false);
    expect(overtimeGuesses(late, limit)).toBe(1);
  });

  it("is no win when the player gives up", () => {
    const gaveUp = giveUp(play(newRound("BRA"), ["JPN"]));
    expect(wonWithinLimit(gaveUp, limit)).toBe(false);
    expect(inOvertime(gaveUp, limit)).toBe(false);
  });
});
