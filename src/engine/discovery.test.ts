import { describe, expect, it } from "vitest";
import countries from "../data/countries.json";
import { discoveryByRegion, discoveryOrder, newlyDiscovered, sharePercent } from "./discovery";
import { legacyEvents, type AnswerEvent } from "./events";
import { stamp } from "./test-stamp";
import type { Country, Facet } from "./types";

const all = countries as Country[];

const answer = (countryId: string, correct: boolean, day = 1, facet: Facet = "flag"): AnswerEvent => ({
  kind: "answer",
  ...stamp(),
  day,
  countryId,
  facet,
  origin: "practice",
  correct,
});

describe("discoveryOrder", () => {
  it("discovers a country on the first right answer, in any facet", () => {
    const events = [answer("BRA", false), answer("ARG", true), answer("BRA", true, 2, "location"), answer("CHL", false)];
    expect(discoveryOrder(events)).toEqual(["ARG", "BRA"]);
  });

  it("keeps a country discovered after later misses", () => {
    expect(discoveryOrder([answer("BRA", true), answer("BRA", false, 2)])).toEqual(["BRA"]);
  });

  it("orders countries by their first right answer, whatever the log order", () => {
    expect(discoveryOrder([answer("PER", true, 5), answer("JPN", true, 3), answer("PER", true, 1)])).toEqual(["PER", "JPN"]);
  });

  it("counts cards carried over from version 1 as discovered", () => {
    expect(discoveryOrder(legacyEvents({ "ITA:flag": { box: 1, due: 4 } }))).toEqual(["ITA"]);
  });

  it("leaves an empty log all blank", () => {
    expect(discoveryOrder([])).toEqual([]);
  });
});

describe("newlyDiscovered", () => {
  it("keeps the discovered countries not yet revealed, in discovery order", () => {
    expect(newlyDiscovered(["ARG", "BRA", "CHL"], new Set(["BRA"]))).toEqual(["ARG", "CHL"]);
    expect(newlyDiscovered(["ARG"], new Set(["ARG"]))).toEqual([]);
  });
});

describe("discoveryByRegion", () => {
  it("counts every playable country once, in 5 regions and 24 subregions", () => {
    const { world, regions } = discoveryByRegion(all, new Set());
    expect(world).toEqual({ found: 0, total: all.length });
    expect(regions.map((r) => r.region).sort()).toEqual(["Africa", "Americas", "Asia", "Europe", "Oceania"]);
    expect(regions.flatMap((r) => r.subregions)).toHaveLength(24);
    expect(regions.reduce((sum, r) => sum + r.total, 0)).toBe(all.length);
    for (const region of regions) {
      expect(region.subregions.reduce((sum, s) => sum + s.total, 0)).toBe(region.total);
    }
  });

  it("adds a discovered country to its subregion, region and the world", () => {
    const { world, regions } = discoveryByRegion(all, new Set(["BRA", "ARG", "JPN"]));
    expect(world.found).toBe(3);
    const americas = regions.find((r) => r.region === "Americas")!;
    expect(americas.found).toBe(2);
    expect(americas.subregions.find((s) => s.subregion === "South America")).toMatchObject({ found: 2, total: 12 });
    expect(americas.subregions.find((s) => s.subregion === "Caribbean")?.found).toBe(0);
    expect(regions.find((r) => r.region === "Asia")?.found).toBe(1);
  });

  it("counts South Sudan in Eastern Africa, as the UN does", () => {
    const { subregions } = discoveryByRegion(all, new Set(["SSD"])).regions.find((r) => r.region === "Africa")!;
    expect(subregions.find((s) => s.subregion === "Eastern Africa")).toMatchObject({ found: 1, total: 18 });
    expect(subregions.find((s) => s.subregion === "Middle Africa")).toMatchObject({ found: 0, total: 9 });
  });

  it("ignores ids that are not in the country list", () => {
    expect(discoveryByRegion(all, new Set(["ESH"])).world.found).toBe(0);
  });
});

describe("sharePercent", () => {
  it("rounds down to whole percents", () => {
    expect(sharePercent({ found: 1, total: 3 })).toBe(33);
    expect(sharePercent({ found: 2, total: 3 })).toBe(66);
    expect(sharePercent({ found: 6, total: 12 })).toBe(50);
  });

  it("reads 0% only with nothing found and 100% only with everything found", () => {
    expect(sharePercent({ found: 0, total: 197 })).toBe(0);
    expect(sharePercent({ found: 1, total: 197 })).toBe(1);
    expect(sharePercent({ found: 196, total: 197 })).toBe(99);
    expect(sharePercent({ found: 197, total: 197 })).toBe(100);
    expect(sharePercent({ found: 0, total: 0 })).toBe(0);
  });
});
