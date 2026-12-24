import { describe, expect, it } from "vitest";
import type { AnswerEvent, ProgressEvent } from "./events";
import { emptyProgress, type Progress } from "./progress";
import type { Round } from "./round";
import { stamp } from "./test-stamp";
import { nearestTitles, titleStates, TITLES, type TitleId, type TitleState } from "./titles";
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

const state = (progress: Progress, id: TitleId) => titleStates(progress, WORLD, isSmall).find((s) => s.title.id === id)!;

describe("titles", () => {
  it("lists every continent's ladder, the world's and the milestones", () => {
    expect(TITLES).toHaveLength(6 * 3 + 13);
  });

  it("starts with everything locked and shows what is missing", () => {
    const progress = emptyProgress();
    expect(titleStates(progress, WORLD, isSmall).every((s) => !s.earned)).toBe(true);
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

describe("nearestTitles", () => {
  const state = (i: number, have: number, need: number): TitleState => ({ title: TITLES[i], earned: have === need, have, need });

  it("puts the furthest along first and leaves out the earned ones", () => {
    const states = [state(0, 1, 10), state(1, 5, 5), state(2, 9, 10), state(3, 1, 2)];
    expect(nearestTitles(states, 2)).toEqual([states[2], states[3]]);
  });

  it("starts with the shortest when none has progress", () => {
    const states = [state(0, 0, 10), state(1, 0, 1), state(2, 0, 5)];
    expect(nearestTitles(states, 3).map((s) => s.need)).toEqual([1, 5, 10]);
  });
});
