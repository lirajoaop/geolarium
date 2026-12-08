import { describe, expect, it } from "vitest";
import distances from "../data/distances.json";
import { createDistanceLookup } from "./distance";
import { rankGuesses } from "./hotcold";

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
