import { describe, expect, it } from "vitest";
import distances from "../data/distances.json";
import { createDistanceLookup } from "./distance";
import { HOTCOLD_GUESS_LIMIT, rankGuesses } from "./hotcold";
import { addGuess, inOvertime, newRound, overtimeGuesses, wonWithinLimit, type Round } from "./round";

const km = createDistanceLookup(distances);

describe("rankGuesses", () => {
  it("lists the closest guess first and the target above touching neighbours", () => {
    const ranked = rankGuesses(["JPN", "PRT", "ARG", "BRA"], "BRA", km);
    expect(ranked.map((g) => g.id)).toEqual(["BRA", "ARG", "PRT", "JPN"]);
    expect(ranked[0].heat).toBe(1);
    expect(ranked[1]).toMatchObject({ km: 0, order: 2 });
  });

  it("keeps play order between guesses at the same distance", () => {
    const ranked = rankGuesses(["PRY", "ARG"], "BRA", km);
    expect(ranked.map((g) => g.id)).toEqual(["PRY", "ARG"]);
  });
});

describe("HOTCOLD_GUESS_LIMIT", () => {
  it("sends a round into overtime instead of ending it, and a late win still counts", () => {
    const wrong = distances.ids.filter((id) => id !== "BRA").slice(0, HOTCOLD_GUESS_LIMIT + 2);
    let round: Round = newRound("BRA");
    for (const id of wrong) {
      const result = addGuess(round, id);
      if ("error" in result) throw new Error(result.error);
      round = result.round;
    }
    expect(round.status).toBe("playing");
    expect(inOvertime(round, HOTCOLD_GUESS_LIMIT)).toBe(true);

    const won = addGuess(round, "BRA");
    if ("error" in won) throw new Error(won.error);
    expect(won.round.status).toBe("won");
    expect(wonWithinLimit(won.round, HOTCOLD_GUESS_LIMIT)).toBe(false);
    expect(overtimeGuesses(won.round, HOTCOLD_GUESS_LIMIT)).toBe(3);
  });
});
