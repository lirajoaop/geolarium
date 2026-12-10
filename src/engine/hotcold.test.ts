import { describe, expect, it } from "vitest";
import distances from "../data/distances.json";
import { createDistanceLookup } from "./distance";
import { balloonAltitude, HOTCOLD_GUESS_LIMIT, latestTrend, rankGuesses, temperature } from "./hotcold";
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

describe("temperature", () => {
  it("runs from freezing far away to the border for a neighbour", () => {
    expect(temperature(14_000)).toBe("freezing");
    expect(temperature(6_000)).toBe("cold");
    expect(temperature(3_000)).toBe("lukewarm");
    expect(temperature(1_000)).toBe("hot");
    expect(temperature(200)).toBe("boiling");
    expect(temperature(0)).toBe("border");
  });
});

describe("balloonAltitude", () => {
  it("sinks as guesses warm and lands only on the target, never on a neighbour", () => {
    const far = balloonAltitude("JPN", "BRA", km);
    const near = balloonAltitude("PRT", "BRA", km);
    const neighbour = balloonAltitude("ARG", "BRA", km);
    expect(far).toBeGreaterThan(near);
    expect(near).toBeGreaterThan(neighbour);
    expect(neighbour).toBeGreaterThan(0);
    expect(balloonAltitude("BRA", "BRA", km)).toBe(0);
  });
});

describe("latestTrend", () => {
  it("says nothing before there is something to compare", () => {
    expect(latestTrend([], "BRA", km)).toBeNull();
    expect(latestTrend(["JPN"], "BRA", km)).toBeNull();
  });

  it("finds the target, but a neighbour is only warmer", () => {
    expect(latestTrend(["JPN", "BRA"], "BRA", km)).toBe("found");
    expect(latestTrend(["JPN", "ARG"], "BRA", km)).toBe("warmer");
  });

  it("shivers when a guess is colder than the one before", () => {
    expect(latestTrend(["ARG", "PRT", "JPN"], "BRA", km)).toBe("colder");
    expect(latestTrend(["ARG", "JPN", "PRT"], "BRA", km)).toBeNull();
  });
});
