import { describe, expect, it } from "vitest";
import { canTakeHint, GUESS_LIMIT, HINTS, hintsTaken, roundOutcome, takeHint } from "./overtime";
import { addGuess, giveUp, newRound, type Round } from "./round";

const LIMIT = 3;

function play(ids: string[], target = "BRA"): Round {
  return ids.reduce((r, id) => {
    const result = addGuess(r, id);
    if ("error" in result) throw new Error(result.error);
    return result.round;
  }, newRound(target));
}

describe("GUESS_LIMIT", () => {
  it("is 12 for Hot/Cold and 6 for Flag", () => {
    expect(GUESS_LIMIT.hotcold).toBe(12);
    expect(GUESS_LIMIT.flag).toBe(6);
  });
});

describe("roundOutcome", () => {
  it("is null while the round is in play, even in overtime", () => {
    expect(roundOutcome(play(["JPN"]), LIMIT)).toBeNull();
    expect(roundOutcome(play(["JPN", "PRT", "MAR", "SEN"]), LIMIT)).toBeNull();
  });

  it("tells the three ways a round ends", () => {
    expect(roundOutcome(play(["JPN", "PRT", "BRA"]), LIMIT)).toBe("won");
    expect(roundOutcome(play(["JPN", "PRT", "MAR", "BRA"]), LIMIT)).toBe("overtime");
    expect(roundOutcome(giveUp(play(["JPN"])), LIMIT)).toBe("gaveUp");
    expect(roundOutcome(giveUp(play(["JPN", "PRT", "MAR", "SEN"])), LIMIT)).toBe("gaveUp");
  });
});

describe("hints", () => {
  it("are only available in overtime", () => {
    const before = play(["JPN", "PRT"]);
    expect(canTakeHint(before, LIMIT)).toBe(false);
    expect(takeHint(before, LIMIT)).toBe(before);
    expect(canTakeHint(play(["JPN", "PRT", "MAR"]), LIMIT)).toBe(true);
  });

  it("come in a fixed order until they run out", () => {
    let round = play(["JPN", "PRT", "MAR"]);
    for (let i = 0; i < HINTS.length + 2; i++) round = takeHint(round, LIMIT);
    expect(round.hints).toBe(HINTS.length);
    expect(hintsTaken(round)).toEqual(["region", "language", "currency", "initial"]);
    expect(canTakeHint(round, LIMIT)).toBe(false);
  });

  it("cannot be taken once the round is over", () => {
    const over = giveUp(play(["JPN", "PRT", "MAR"]));
    expect(canTakeHint(over, LIMIT)).toBe(false);
  });
});
