import { describe, expect, it } from "vitest";
import { legacyEvents, type AnswerEvent, type Origin } from "./events";
import { deriveXp, levelCost, levelOf, XP } from "./progression";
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
    expect(deriveXp([answer(1, true, "daily")]).total).toBe(2 * XP.box + XP.dailyWin);
    // Free win also enters at box 2, without the daily bonus.
    expect(deriveXp([answer(1, true, "free")]).total).toBe(2 * XP.box);
    expect(deriveXp([answer(1, true)]).total).toBe(XP.box);
  });

  it("never takes XP away for a miss", () => {
    const events = [answer(1, true), answer(2, false)];
    expect(deriveXp(events).total).toBe(XP.box);
  });

  it("pays the mastery bonus once per card", () => {
    // 1 → 2 → 3 → 4 (mastered), miss, then climb back to 4.
    const climb = (from: number) => [answer(from, true), answer(from + 1, true), answer(from + 3, true), answer(from + 7, true)];
    const once = deriveXp(climb(1)).total;
    expect(once).toBe(4 * XP.box + XP.mastery);
    const twice = deriveXp([...climb(1), answer(20, false), ...climb(21)]).total;
    expect(twice).toBe(once + 4 * XP.box);
  });

  it("gives a token for a right answer that is only practice", () => {
    const events = [answer(1, true, "atlas"), answer(1, true, "atlas"), answer(1, false, "atlas")];
    const { total, byId } = deriveXp(events);
    expect(total).toBe(XP.box + XP.practice);
    expect(byId.get(events[1].id)).toBe(XP.practice);
    expect(byId.has(events[2].id)).toBe(false);
  });

  it("counts a carried-over card as if it had climbed to its box", () => {
    expect(deriveXp(legacyEvents({ "BRA:flag": { box: 2, due: 5 } })).total).toBe(2 * XP.box);
    expect(deriveXp(legacyEvents({ "BRA:flag": { box: 4, due: 20 } })).total).toBe(4 * XP.box + XP.mastery);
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
