import { describe, expect, it } from "vitest";
import {
  answerPathDay,
  claimPathDays,
  climbedDays,
  closePathDay,
  dayHeight,
  flyPathDay,
  isDayOver,
  NO_DAYS,
  parsePathDays,
  pathStats,
  releasePathDays,
  restorePathDay,
  withoutPathDay,
  type PathDays,
} from "./path-days";
import { newPathRound, type Band, type PathRound, type Prompt } from "./prompts";

/** Question `n` has a right answer of each band: "n1" to "n5". */
const prompts = [1, 2, 3, 4, 5].map(
  (n): Prompt => ({ id: `border:${n}`, kind: "border", value: `${n}`, answers: ([1, 2, 3, 4, 5] as Band[]).map((band) => ({ id: `${n}${band}`, band })) }),
);
const byId = new Map(prompts.map((p) => [p.id, p]));
const countries = new Set([...prompts.flatMap((p) => p.answers.map((a) => a.id)), "miss"]);
const fresh = newPathRound(prompts);
const roundOf = (days: PathDays, day: number) => (days.days[day] ? restorePathDay(days.days[day], byId, countries)! : fresh);

/** Plays a day with these answers, the balloon flying after each one. */
const play = (days: PathDays, day: number, answers: string[]) =>
  answers.reduce((now, id) => flyPathDay(answerPathDay(now, day, roundOf(now, day), id), day), days);
const BEST = ["15", "25", "35", "45", "55"];
const WITH_MISS = ["15", "miss", "35", "45", "51"];

describe("a daily climb", () => {
  it("comes back the same after being stored", () => {
    const days = { ...answerPathDay(play(play(NO_DAYS, 3, WITH_MISS), 4, ["11"]), 4, roundOf(play(NO_DAYS, 4, ["11"]), 4), "25"), owner: "ana" };
    expect(days.days[4]).toEqual({ prompts: prompts.map((p) => p.id), answers: ["11", "25"], bands: [1, 5], flown: 1 });
    expect(parsePathDays(JSON.parse(JSON.stringify(days)))).toEqual(days);
  });

  it("takes an answer once a question, only after the balloon has flown", () => {
    const first = answerPathDay(NO_DAYS, 7, fresh, "15");
    expect(answerPathDay(first, 7, roundOf(first, 7), "25")).toBe(first);
    const flown = flyPathDay(first, 7);
    expect(flyPathDay(flown, 7)).toBe(flown);
    expect(answerPathDay(flown, 7, roundOf(flown, 7), "15")).toBe(flown);
    const over = play(NO_DAYS, 7, BEST);
    expect(isDayOver(over.days[7])).toBe(true);
    expect(answerPathDay(over, 7, roundOf(over, 7), "miss")).toBe(over);
  });

  it("does not take the answer of a tab left behind", () => {
    const ahead = play(NO_DAYS, 7, ["15", "25"]);
    const behind = roundOf(play(NO_DAYS, 7, ["15"]), 7);
    expect(answerPathDay(ahead, 7, behind, "21")).toBe(ahead);
    expect(answerPathDay(ahead, 7, fresh, "11")).toBe(ahead);
  });

  it("keeps each day apart", () => {
    const days = play(play(NO_DAYS, 7, BEST), 8, ["11"]);
    expect(Object.keys(days.days)).toEqual(["7", "8"]);
    expect(days.days[7].answers).toEqual(BEST);
    expect(flyPathDay(days, 9)).toBe(days);
    expect(Object.keys(withoutPathDay(days, 8).days)).toEqual(["7"]);
  });
});

describe("a day read back", () => {
  it("leaves out what is malformed and keeps the rest", () => {
    const good = play(NO_DAYS, 3, ["15"]).days[3];
    const days = { 3: good, 4: { ...good, bands: [] }, 5: { ...good, bands: [6] }, 6: { ...good, prompts: [] }, 7: null, x: good };
    expect(parsePathDays({ version: 1, days })).toEqual({ version: 1, days: { 3: good } });
    for (const bad of [null, "x", {}, { version: 2, days }, { version: 1, days: null }, { version: 1, days, owner: 3 }]) {
      expect(parsePathDays(bad)).toEqual(NO_DAYS);
    }
  });

  it("keeps the height it was played with when the rarity changes", () => {
    const day = play(NO_DAYS, 3, BEST).days[3];
    const cheaper = new Map(prompts.map((p) => [p.id, { ...p, answers: p.answers.map((a) => ({ ...a, band: 1 as const })) }]));
    expect(restorePathDay(day, cheaper, countries)!.answers.map((a) => a.band)).toEqual([5, 5, 5, 5, 5]);
    expect(dayHeight(day)).toBe(8849);
  });

  it("goes on with a question no longer drawn, and keeps its answers for the end", () => {
    const now = new Map(prompts.map((p) => [p.id, p === prompts[1] ? { ...p, undrawn: true as const } : p]));
    const begun = play(NO_DAYS, 3, ["15"]);
    const round = restorePathDay(begun.days[3], now, countries)!;
    const next = answerPathDay(begun, 3, round, "25").days[3];
    expect(next.bands).toEqual([5, 5]);
    expect(restorePathDay(next, now, countries)!.prompts[1].answers).toEqual(prompts[1].answers);
  });

  it("still shows a finished round whose question is gone, but not one to go on with", () => {
    const fewer = new Map([...byId].slice(1));
    const round: PathRound = restorePathDay(play(NO_DAYS, 3, BEST).days[3], fewer, countries)!;
    expect(round.prompts[0]).toEqual({ id: "border:1", kind: "border", value: "1", answers: [] });
    expect(round.prompts[1]).toBe(prompts[1]);
    expect(restorePathDay(play(NO_DAYS, 3, ["15"]).days[3], fewer, countries)).toBeNull();
    expect(restorePathDay(play(NO_DAYS, 3, BEST).days[3], byId, new Set(["15"]))).toBeNull();
  });

  it("stays with its account", () => {
    const days = play(NO_DAYS, 3, BEST);
    expect(claimPathDays(days, undefined)).toBe(days);
    const mine = claimPathDays(days, "ana");
    expect(mine).toEqual({ ...days, owner: "ana" });
    expect(claimPathDays(mine, "ana")).toBe(mine);
    // Signed out, the same player goes on.
    expect(claimPathDays(mine, undefined)).toBe(mine);
    expect(claimPathDays(mine, "bia")).toEqual({ ...NO_DAYS, owner: "bia" });
  });

  it("goes to the next account if played signed out and in no history", () => {
    const [day] = Object.values(play(NO_DAYS, 3, BEST).days);
    const signedOut = { ...day, signedOut: true as const };
    const mine: PathDays = { version: 1, days: { 3: day, 4: { ...signedOut, synced: true }, 5: { ...signedOut, closed: true }, 6: signedOut }, owner: "ana", skipped: 1 };
    expect(claimPathDays(mine, "bia")).toEqual({ version: 1, days: { 5: signedOut, 6: signedOut }, owner: "bia" });
  });

  it("goes on closed to the daily server once it is", () => {
    const begun = flyPathDay(answerPathDay(NO_DAYS, 7, fresh, "15"), 7);
    const closed = closePathDay(begun, 7);
    expect(closePathDay(closed, 7)).toBe(closed);
    expect(closePathDay(begun, 8)).toBe(begun);
    expect(answerPathDay(closed, 7, roundOf(closed, 7), "25").days[7]).toMatchObject({ answers: ["15", "25"], closed: true });
    expect(parsePathDays(JSON.parse(JSON.stringify(closed)))).toEqual(closed);
  });

  it("is free for the next account once its own is erased", () => {
    const [mine] = Object.values(play(NO_DAYS, 3, BEST).days);
    const free = releasePathDays({ version: 1, days: { 3: { ...mine, synced: true } }, owner: "ana", skipped: 2 });
    expect(claimPathDays(free, "bia")).toEqual({ version: 1, days: { 3: mine }, owner: "bia" });
  });

  it("remembers an answer given signed out", () => {
    const first = flyPathDay(answerPathDay(NO_DAYS, 7, fresh, "15", true), 7);
    const second = answerPathDay(first, 7, roundOf(first, 7), "25");
    expect(second.days[7]).toMatchObject({ answers: ["15", "25"], signedOut: true });
    const stored: PathDays = { ...second, skipped: 1, days: { ...second.days, 8: { ...play(NO_DAYS, 8, BEST).days[8], synced: true } } };
    expect(parsePathDays(JSON.parse(JSON.stringify(stored)))).toEqual(stored);
  });
});

describe("the history of daily climbs", () => {
  const days = play(play(play(NO_DAYS, 3, BEST), 4, WITH_MISS), 5, ["15"]);

  it("counts the finished days, and the ones with no miss as perfect", () => {
    expect([...climbedDays(days)]).toEqual([3, 4]);
    expect([...climbedDays(days, true)]).toEqual([3]);
  });

  it("sums up the finished climbs", () => {
    expect(pathStats(days)).toEqual({ played: 2, averageHeight: 7256, bestHeight: 8849, bands: { 1: 1, 2: 0, 3: 0, 4: 0, 5: 8 }, missed: 1 });
    expect(pathStats(NO_DAYS)).toMatchObject({ played: 0, averageHeight: null, bestHeight: null });
  });
});
