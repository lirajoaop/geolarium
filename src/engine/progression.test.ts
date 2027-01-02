import { describe, expect, it } from "vitest";
import { legacyEvents, type AnswerEvent, type Origin } from "./events";
import { NO_DAYS, type PathDays } from "./path-days";
import { deriveXp, levelCost, levelOf, XP } from "./progression";
import { climbs, finished } from "./test-climbs";
import { stamp } from "./test-stamp";

const answer = (day: number, correct: boolean, origin: Origin = "practice", countryId = "BRA"): AnswerEvent => ({
  kind: "answer",
  ...stamp(),
  day,
  countryId,
  facet: "flag",
  origin,
  correct,
});

describe("deriveXp", () => {
  it("pays per box climbed and adds the daily win bonus", () => {
    // Daily win: new card straight to box 2.
    expect(deriveXp([answer(1, true, "daily")], NO_DAYS).total).toBe(2 * XP.box + XP.dailyWin);
    // Free win also enters at box 2, without the daily bonus.
    expect(deriveXp([answer(1, true, "free")], NO_DAYS).total).toBe(2 * XP.box);
    expect(deriveXp([answer(1, true)], NO_DAYS).total).toBe(XP.box);
  });

  it("never takes XP away for a miss", () => {
    const events = [answer(1, true), answer(2, false)];
    expect(deriveXp(events, NO_DAYS).total).toBe(XP.box);
  });

  it("pays the mastery bonus once per card", () => {
    // 1 → 2 → 3 → 4 (mastered), miss, then climb back to 4.
    const climb = (from: number) => [answer(from, true), answer(from + 1, true), answer(from + 3, true), answer(from + 7, true)];
    const once = deriveXp(climb(1), NO_DAYS).total;
    expect(once).toBe(4 * XP.box + XP.mastery);
    const twice = deriveXp([...climb(1), answer(20, false), ...climb(21)], NO_DAYS).total;
    expect(twice).toBe(once + 4 * XP.box);
  });

  it("gives a token for a right answer that is only practice", () => {
    const events = [answer(1, true, "atlas"), answer(1, true, "atlas"), answer(1, false, "atlas")];
    const { total, byId } = deriveXp(events, NO_DAYS);
    expect(total).toBe(XP.box + XP.practice);
    expect(byId.get(events[1].id)).toBe(XP.practice);
    expect(byId.has(events[2].id)).toBe(false);
  });

  it("counts a carried-over card as if it had climbed to its box", () => {
    expect(deriveXp(legacyEvents({ "BRA:flag": { box: 2, due: 5 } }), NO_DAYS).total).toBe(2 * XP.box);
    expect(deriveXp(legacyEvents({ "BRA:flag": { box: 4, due: 20 } }), NO_DAYS).total).toBe(4 * XP.box + XP.mastery);
  });
});

describe("the XP of the daily climbs", () => {
  const xp = (days: PathDays, events: AnswerEvent[] = []) => deriveXp(events, days).total;

  it("pays 10 for finishing and 4 per band of each right answer", () => {
    expect(xp(climbs({ 1: [["BRA", 3], ["ARG", 3], ["CHL", 3], ["PER", 3], ["URY", 3]] }))).toBe(70);
    expect(xp(climbs({ 1: [["TUV", 5], ["NRU", 5], ["PLW", 5], ["KIR", 5], ["TON", 5]] }))).toBe(110);
    expect(xp(climbs({ 1: [["BRA", 1], ["ARG", null], ["CHL", 5], ["PER", null], ["URY", null]] }))).toBe(10 + 4 + 20);
    expect(xp(finished([1]))).toBe(10);
    expect(xp(NO_DAYS)).toBe(0);
  });

  it("pays each answer of a day not over as it comes, and the rest on the last one", () => {
    const given = [["BRA", 2], ["ARG", null], ["CHL", 4], ["PER", 1], ["URY", 3]] as const;
    const after = [0, 1, 2, 3, 4, 5].map((n) => xp(climbs({ 1: given.slice(0, n) })));
    expect(after).toEqual([0, 8, 8, 24, 28, 50]);
  });

  it("counts every day already played, the same country again included", () => {
    expect(xp(climbs({ 1: [["BRA", 1]], 2: [["BRA", 1]], 9: [["BRA", 1]] }))).toBe(12);
    expect(xp(finished([3, 4, 5]))).toBe(30);
  });

  it("adds to the log without changing what its events are worth", () => {
    const events = [answer(1, true, "daily"), answer(2, true)];
    const days = climbs({ 1: [["BRA", 5]] });
    const alone = deriveXp(events, NO_DAYS);
    const both = deriveXp(events, days);
    expect(both.total).toBe(alone.total + 20);
    expect(both.byId).toEqual(alone.byId);
  });
});

describe("levelOf", () => {
  it("costs 100 for the first level and 25 more for each one after", () => {
    expect(levelCost(1)).toBe(100);
    expect(levelCost(3)).toBe(150);
    expect(levelOf(0)).toEqual({ level: 1, into: 0, needed: 100 });
    expect(levelOf(99)).toEqual({ level: 1, into: 99, needed: 100 });
    expect(levelOf(100)).toEqual({ level: 2, into: 0, needed: 125 });
    expect(levelOf(100 + 125 + 10)).toEqual({ level: 3, into: 10, needed: 150 });
  });
});
