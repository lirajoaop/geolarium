import { describe, expect, it } from "vitest";
import countries from "../data/countries.json";
import { discoveryByRegion, discoveryOrder, newlyDiscovered, sharePercent } from "./discovery";
import { legacyEvents, type AnswerEvent, type ProgressEvent } from "./events";
import { NO_DAYS, type PathDays } from "./path-days";
import { adoptServerDay } from "./path-sync";
import { climbs } from "./test-climbs";
import { stamp } from "./test-stamp";
import type { Country, Facet } from "./types";

const all = countries as Country[];
const known = new Set(all.map((c) => c.id));
const order = (events: ProgressEvent[], days: PathDays = NO_DAYS) => discoveryOrder(events, days, known);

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
    expect(order(events)).toEqual(["ARG", "BRA"]);
  });

  it("keeps a country discovered after later misses", () => {
    expect(order([answer("BRA", true), answer("BRA", false, 2)])).toEqual(["BRA"]);
  });

  it("orders countries by their first right answer, whatever the log order", () => {
    expect(order([answer("PER", true, 5), answer("JPN", true, 3), answer("PER", true, 1)])).toEqual(["PER", "JPN"]);
  });

  it("counts cards carried over from version 1 as discovered", () => {
    expect(order(legacyEvents({ "ITA:flag": { box: 1, due: 4 } }))).toEqual(["ITA"]);
  });

  it("leaves an empty log all blank", () => {
    expect(order([])).toEqual([]);
  });
});

describe("discoveryOrder and the daily climbs", () => {
  it("discovers the country of each right answer, in the order of the days", () => {
    const days = climbs({ 10: [["PER", 1], ["CHL", null], ["JPN", 5]], 9: [["BRA", 2], ["PER", 3]] });
    expect(order([], days)).toEqual(["BRA", "PER", "JPN"]);
  });

  it("puts the answers of a climb after the events of its day and before the next ones", () => {
    const days = climbs({ 2: [["JPN", 3], ["ARG", 1]], 4: [["ITA", 2]] });
    const events = [answer("BRA", true, 2), answer("ARG", true, 1), answer("PER", true, 3), answer("ITA", true, 5)];
    expect(order(events, days)).toEqual(["ARG", "BRA", "JPN", "PER", "ITA"]);
  });

  it("leaves out a country the data no longer has, of a climb or of the log", () => {
    expect(order([answer("YYY", true)], climbs({ 1: [["ZZZ", 5], ["BRA", 1]] }))).toEqual(["BRA"]);
  });

  it("follows the climb of the server when it takes the place of this device's", () => {
    const here = climbs({ 7: [["BRA", 1], ["PER", 2]] });
    const before = order([], here);
    const there = adoptServerDay(here, 7, { prompts: here.days[7].prompts, answers: ["JPN", "PER"], bands: [4, 2], unranked: false });
    expect(order([], there)).toEqual(["JPN", "PER"]);
    expect(newlyDiscovered(order([], there), new Set(before))).toEqual(["JPN"]);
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
