import { describe, expect, it } from "vitest";
import { dailyEventId, type AnswerEvent, type ProgressEvent } from "./events";
import { climbedDays, type PathDays } from "./path-days";
import { emptyProgress, type Progress } from "./progress";
import type { Round } from "./round";
import { playerStreak } from "./streak";
import { stamp } from "./test-stamp";
import { latestTitles, nearestTitles, titleStates, TITLES, type TitleId, type TitleState } from "./titles";
import type { Country, Facet } from "./types";

const country = (id: string, region: string, subregion: string, extra: Partial<Country> = {}): Country =>
  ({ id, region, subregion, landlocked: false, onMap: true, areaKm2: 1e5, ...extra }) as Country;

/** A tiny world: two continents, one of them with an island subregion. */
const WORLD: Country[] = [
  country("AAA", "Europe", "Western Europe"),
  country("BBB", "Europe", "Western Europe", { landlocked: true }),
  country("CCC", "Oceania", "Polynesia", { areaKm2: 100 }),
  country("DDD", "Oceania", "Australia and New Zealand"),
];
const isSmall = (c: Country) => c.areaKm2 < 2500;

const right = (countryId: string, day: number, facet: Facet = "flag"): AnswerEvent => ({
  kind: "answer",
  ...stamp(),
  day,
  countryId,
  facet,
  origin: "practice",
  correct: true,
});

/** Right answers on the days that climb a new card to mastered (box 4). */
const master = (countryId: string, facet: Facet, from = 1): AnswerEvent[] =>
  [0, 1, 3, 7].map((d) => right(countryId, from + d, facet));

const withEvents = (events: ProgressEvent[], daily: Partial<Progress["daily"]> = {}): Progress => ({
  ...emptyProgress(),
  events,
  daily: { ...emptyProgress().daily, ...daily },
});

const NONE: ReadonlySet<number> = new Set();

const state = (progress: Progress, id: TitleId, climbed = NONE) => titleStates(progress, climbed, WORLD, isSmall).find((s) => s.title.id === id)!;

describe("titles", () => {
  it("lists every continent's ladder, the world's and the milestones", () => {
    expect(TITLES).toHaveLength(6 * 3 + 13);
  });

  it("starts with everything locked and shows what is missing", () => {
    const progress = emptyProgress();
    expect(titleStates(progress, NONE, WORLD, isSmall).every((s) => !s.earned)).toBe(true);
    expect(state(progress, "traveller:Europe")).toMatchObject({ have: 0, need: 2 });
  });

  it("climbs the ladder: discovered, one category mastered, both mastered", () => {
    const traveller = withEvents([right("AAA", 1), right("BBB", 1)]);
    expect(state(traveller, "traveller:Europe").earned).toBe(true);
    expect(state(traveller, "connoisseur:Europe").earned).toBe(false);

    const connoisseur = withEvents([...master("AAA", "flag"), ...master("BBB", "flag")]);
    expect(state(connoisseur, "connoisseur:Europe").earned).toBe(true);
    expect(state(connoisseur, "cartographer:Europe")).toMatchObject({ earned: false, have: 0, need: 2 });

    // One country with flags, the other with locations: not the same category everywhere.
    const mixed = withEvents([...master("AAA", "flag"), ...master("BBB", "location")]);
    expect(state(mixed, "connoisseur:Europe")).toMatchObject({ earned: false, have: 1 });

    const both = ["AAA", "BBB"].flatMap((id) => [...master(id, "flag"), ...master(id, "location")]);
    expect(state(withEvents(both), "cartographer:Europe").earned).toBe(true);
    expect(state(withEvents(both), "cartographer:world")).toMatchObject({ earned: false, have: 2, need: 4 });
  });

  it("keeps a title once reached, even if a card drops back", () => {
    const events = [...master("AAA", "flag"), ...master("BBB", "flag"), { ...right("AAA", 30), correct: false }];
    const progress = withEvents(events);
    expect(state(progress, "connoisseur:Europe")).toMatchObject({ earned: true, have: 2 });
  });

  it("counts discovery milestones by group", () => {
    const progress = withEvents([right("BBB", 1), right("CCC", 1)]);
    expect(state(progress, "firstColour").earned).toBe(true);
    expect(state(progress, "roundTheWorld").earned).toBe(true);
    expect(state(progress, "solidGround").earned).toBe(true);
    expect(state(progress, "archipelago").earned).toBe(true);
    expect(state(progress, "smallWonders").earned).toBe(true);
    expect(state(progress, "halfTheWorld").earned).toBe(true);
    // Polynesia is a whole subregion of one country.
    expect(state(progress, "neighbourhood").earned).toBe(true);
    expect(state(withEvents([right("AAA", 1)]), "neighbourhood")).toMatchObject({ earned: false, have: 1, need: 2 });
  });

  it("doesn't count a miss as a discovery", () => {
    const progress = withEvents([{ ...right("AAA", 1), correct: false }]);
    expect(state(progress, "firstColour").earned).toBe(false);
  });

  it("reads streaks and daily feats from the daily rounds", () => {
    const won = (target: string, guesses: string[]): Round => ({ target, guesses, status: "won", hints: 0 });
    const flag = Object.fromEntries(Array.from({ length: 10 }, (_, i) => [String(i + 1), won("AAA", ["AAA"])]));
    const hotcold = { "3": won("AAA", ["BBB", "CCC", "AAA"]) };
    const progress = withEvents([], { flag, hotcold });
    expect(state(progress, "flagFirst").earned).toBe(true);
    expect(state(progress, "bullseye").earned).toBe(true);
    expect(state(progress, "onTheRoad").earned).toBe(true);
    expect(state(progress, "atlasHabit")).toMatchObject({ earned: false, have: 10, need: 30 });
    const slow = withEvents([], { hotcold: { "3": won("AAA", ["BBB", "CCC", "DDD", "AAA"]) } });
    expect(state(slow, "bullseye").earned).toBe(false);
  });
});

describe("the streak titles and the daily climb", () => {
  const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
  const wins = (days: number[]) =>
    Object.fromEntries(days.map((day): [string, Round] => [String(day), { target: "AAA", guesses: ["BBB", "AAA"], status: "won", hints: 0 }]));
  /** The climbs saved on these days, the last one with this many answers. */
  const climbs = (days: number[], last = 5): PathDays => ({
    version: 1,
    days: Object.fromEntries(
      days.map((day, i) => {
        const n = i === days.length - 1 ? last : 5;
        return [String(day), { prompts: [], answers: Array(n).fill("AAA"), bands: Array(n).fill(null), flown: n }];
      }),
    ),
  });

  it("are earned by climbs alone", () => {
    expect(state(emptyProgress(), "onTheRoad", new Set(range(1, 7)))).toMatchObject({ earned: true, order: 0 });
    expect(state(emptyProgress(), "atlasHabit", new Set(range(1, 29)))).toMatchObject({ earned: false, have: 29 });
    expect(state(emptyProgress(), "atlasHabit", new Set(range(1, 30))).earned).toBe(true);
  });

  it("join climbs and wins, in any order and on the same day", () => {
    const progress = withEvents([{ ...right("AAA", 4), id: dailyEventId("flag", 4), origin: "daily" }], { flag: wins([2, 4, 6]) });
    expect(state(progress, "onTheRoad", new Set([7, 5, 4, 3, 1])).earned).toBe(true);
    expect(state(progress, "onTheRoad", new Set([1, 3, 4, 7]))).toMatchObject({ earned: false, have: 4 });
  });

  it("give nothing else for a climb", () => {
    const earned = titleStates(emptyProgress(), new Set(range(1, 30)), WORLD, isSmall).filter((s) => s.earned);
    expect(earned.map((s) => s.title.id)).toEqual(["onTheRoad", "atlasHabit"]);
  });

  it("stay with whoever had them, whatever was climbed", () => {
    const progress = withEvents([], { hotcold: wins(range(1, 7)) });
    for (const climbed of [NONE, new Set([20]), new Set(range(3, 5))]) expect(state(progress, "onTheRoad", climbed).earned).toBe(true);
  });

  it("agree with the streak the lobby shows", () => {
    const cases = [
      [wins([1, 2, 3]), climbs(range(4, 7))],
      [wins([1, 2, 3]), climbs(range(4, 7), 4)],
      [wins([1, 2, 9]), climbs([1, 3, 5, 6, 7, 8])],
    ] as const;
    for (const [hotcold, days] of cases) {
      const progress = withEvents([], { hotcold });
      const { best } = playerStreak(progress, days, 10);
      expect(state(progress, "atlasHabit", climbedDays(days)).have).toBe(best);
      expect(state(progress, "onTheRoad", climbedDays(days)).earned).toBe(best >= 7);
    }
  });
});

describe("latestTitles", () => {
  const ids = (progress: Progress, count = 3) => latestTitles(titleStates(progress, NONE, WORLD, isSmall), count).map((s) => s.title.id);
  const won = (guesses: string[]): Round => ({ target: "AAA", guesses, status: "won", hints: 0 });

  it("follows the order the titles were reached, not the order of the list", () => {
    // Oceania's traveller comes after Europe's in the list, but was reached first.
    const progress = withEvents([right("CCC", 1), right("DDD", 2), right("AAA", 3), right("BBB", 4)]);
    const order = ids(progress, TITLES.length);
    expect(order.indexOf("traveller:Oceania")).toBeLessThan(order.indexOf("traveller:Europe"));
    expect(order[0]).toBe("firstColour");
  });

  it("keeps only the last ones, the newest at the end", () => {
    const progress = withEvents([...master("AAA", "flag"), ...master("BBB", "flag", 20)]);
    expect(ids(progress, 1)).toEqual(["connoisseur:Europe"]);
  });

  it("places a daily milestone on the day it was reached", () => {
    const log = [right("AAA", 1), right("CCC", 5)];
    const before = ids(withEvents(log, { hotcold: { "3": won(["AAA"]) } }), TITLES.length);
    expect(before.indexOf("bullseye")).toBeGreaterThan(before.indexOf("firstColour"));
    expect(before.indexOf("bullseye")).toBeLessThan(before.indexOf("roundTheWorld"));
    expect(ids(withEvents(log, { hotcold: { "9": won(["AAA"]) } }), 1)).toEqual(["bullseye"]);
  });

  it("places a daily milestone among the answers of its day when the log has its event", () => {
    const daily = { ...right("AAA", 1, "location"), id: dailyEventId("hotcold", 1), origin: "daily" as const };
    const order = ids(withEvents([daily, right("BBB", 1), right("CCC", 1)], { hotcold: { "1": won(["AAA"]) } }), TITLES.length);
    expect(order.indexOf("bullseye")).toBeLessThan(order.indexOf("traveller:Europe"));
  });

  it("counts a streak across both modes and restarts it after a gap", () => {
    const days = (from: number, to: number) => Object.fromEntries(Array.from({ length: to - from + 1 }, (_, i) => [String(from + i), won(["BBB", "AAA"])]));
    expect(state(withEvents([], { hotcold: days(1, 4), flag: days(5, 7) }), "onTheRoad").earned).toBe(true);
    expect(state(withEvents([], { hotcold: days(1, 4), flag: days(6, 8) }), "onTheRoad")).toMatchObject({ earned: false, have: 4, order: null });
  });

  it("places a climb at the end of its day", () => {
    const week = new Set([1, 2, 3, 4, 5, 6, 7]);
    const progress = withEvents([right("AAA", 7), right("CCC", 8)]);
    const order = latestTitles(titleStates(progress, week, WORLD, isSmall), TITLES.length).map((s) => s.title.id);
    expect(order.indexOf("onTheRoad")).toBeGreaterThan(order.indexOf("firstColour"));
    expect(order.indexOf("onTheRoad")).toBeLessThan(order.indexOf("roundTheWorld"));
  });

  it("is empty with nothing earned", () => {
    expect(ids(emptyProgress())).toEqual([]);
  });
});

describe("nearestTitles", () => {
  const state = (i: number, have: number, need: number): TitleState => ({ title: TITLES[i], earned: have === need, have, need, order: have === need ? 0 : null });

  it("puts the furthest along first and leaves out the earned ones", () => {
    const states = [state(0, 1, 10), state(1, 5, 5), state(2, 9, 10), state(3, 1, 2)];
    expect(nearestTitles(states, 2)).toEqual([states[2], states[3]]);
  });

  it("starts with the shortest when none has progress", () => {
    const states = [state(0, 0, 10), state(1, 0, 1), state(2, 0, 5)];
    expect(nearestTitles(states, 3).map((s) => s.need)).toEqual([1, 5, 10]);
  });
});
