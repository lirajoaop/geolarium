import { describe, expect, it } from "vitest";
import {
  bestStreak,
  cardKey,
  currentStreak,
  emptyProgress,
  migrate,
  modeStats,
  saveDailyRound,
  type Progress,
} from "./progress";
import type { Round } from "./round";

const won = (target = "BRA"): Round => ({ target, guesses: ["ARG", target], status: "won", hints: 0 });
const lost = (target = "BRA"): Round => ({ target, guesses: [], status: "lost", hints: 0 });
const playing = (target = "BRA"): Round => ({ target, guesses: ["ARG"], status: "playing", hints: 0 });
/** Won on guess 14: two past Hot/Cold's limit of 12. */
const wonInOvertime = (target = "BRA"): Round => ({
  target,
  guesses: [...Array.from({ length: 13 }, (_, i) => `X${i}`), target],
  status: "won",
  hints: 1,
});

function withDays(rounds: Record<number, Round>, mode: "hotcold" | "flag" = "hotcold"): Progress {
  return Object.entries(rounds).reduce(
    (p, [day, round]) => saveDailyRound(p, mode, Number(day), round, 0),
    emptyProgress(),
  );
}

describe("migrate", () => {
  it("starts fresh from nothing, garbage or another version", () => {
    expect(migrate(null)).toEqual(emptyProgress());
    expect(migrate("oops")).toEqual(emptyProgress());
    expect(migrate({ version: 99, daily: { hotcold: { 1: won() } } })).toEqual(emptyProgress());
  });

  it("keeps valid rounds and cards and drops malformed ones", () => {
    const saved = JSON.parse(JSON.stringify(withDays({ 5: won() })));
    saved.daily.hotcold[6] = { target: 3 };
    saved.cards.bad = { box: "x" };
    const progress = migrate(saved);
    expect(Object.keys(progress.daily.hotcold)).toEqual(["5"]);
    expect(Object.keys(progress.cards)).toEqual([cardKey("BRA", "location")]);
  });
});

describe("migrate rounds saved before overtime", () => {
  it("gives them no hints taken", () => {
    const saved = JSON.parse(JSON.stringify(withDays({ 5: won() })));
    delete saved.daily.hotcold[5].hints;
    expect(migrate(saved).daily.hotcold[5].hints).toBe(0);
  });
});

describe("saveDailyRound", () => {
  it("reviews the mode's facet once, when the round ends", () => {
    let p = saveDailyRound(emptyProgress(), "flag", 10, playing(), 0);
    expect(p.cards).toEqual({});
    p = saveDailyRound(p, "flag", 10, won(), 0);
    expect(p.cards[cardKey("BRA", "flag")]).toEqual({ box: 2, due: 12 });
    p = saveDailyRound(p, "flag", 10, won(), 0);
    expect(p.cards[cardKey("BRA", "flag")].box).toBe(2);
  });

  it("sends a win in overtime back to box 1, like giving up", () => {
    const start: Progress = { ...emptyProgress(), cards: { [cardKey("BRA", "location")]: { box: 3, due: 0 } } };
    const p = saveDailyRound(start, "hotcold", 10, wonInOvertime(), 0);
    expect(p.cards[cardKey("BRA", "location")]).toEqual({ box: 1, due: 11 });
  });

  it("moves a known card up from box 2 on a win within the limit", () => {
    const start: Progress = { ...emptyProgress(), cards: { [cardKey("BRA", "location")]: { box: 3, due: 0 } } };
    expect(saveDailyRound(start, "hotcold", 10, won(), 0).cards[cardKey("BRA", "location")].box).toBe(4);
  });

  it("sends a lost country back to box 1", () => {
    const start: Progress = { ...emptyProgress(), cards: { [cardKey("BRA", "location")]: { box: 3, due: 0 } } };
    const p = saveDailyRound(start, "hotcold", 10, lost(), 0);
    expect(p.cards[cardKey("BRA", "location")].box).toBe(1);
  });
});

describe("streaks", () => {
  it("counts consecutive won days up to today", () => {
    expect(currentStreak(withDays({ 8: won(), 9: won(), 10: won() }), ["hotcold"], 10)).toBe(3);
  });

  it("keeps yesterday's streak while today is still unplayed", () => {
    expect(currentStreak(withDays({ 8: won(), 9: won() }), ["hotcold"], 10)).toBe(2);
    expect(currentStreak(withDays({ 8: won(), 9: won(), 10: playing() }), ["hotcold"], 10)).toBe(2);
  });

  it("breaks on a lost or skipped day", () => {
    expect(currentStreak(withDays({ 7: won(), 9: lost(), 10: won() }), ["hotcold"], 10)).toBe(1);
    expect(currentStreak(withDays({ 6: won(), 7: won() }), ["hotcold"], 10)).toBe(0);
  });

  it("joins modes: a day counts if any mode was won", () => {
    const p = saveDailyRound(withDays({ 9: won() }, "hotcold"), "flag", 10, won(), 0);
    expect(currentStreak(p, ["hotcold", "flag"], 10)).toBe(2);
    expect(currentStreak(p, ["hotcold"], 10)).toBe(1);
  });

  it("finds the longest run ever", () => {
    expect(bestStreak(withDays({ 1: won(), 2: won(), 3: won(), 5: won(), 6: won() }), ["hotcold"])).toBe(3);
    expect(bestStreak(emptyProgress(), ["hotcold"])).toBe(0);
  });
});

describe("perfect streak", () => {
  it("keeps the streak through overtime but not the perfect streak", () => {
    const p = withDays({ 1: won(), 2: wonInOvertime(), 3: won(), 4: won() });
    expect(currentStreak(p, ["hotcold"], 4)).toBe(4);
    expect(currentStreak(p, ["hotcold"], 4, "perfect")).toBe(2);
    expect(bestStreak(p, ["hotcold"], "perfect")).toBe(2);
  });

  it("breaks both when the player gives up", () => {
    const p = withDays({ 1: won(), 2: lost(), 3: won() });
    expect(currentStreak(p, ["hotcold"], 3)).toBe(1);
    expect(currentStreak(p, ["hotcold"], 3, "perfect")).toBe(1);
  });

  it("uses each mode's own limit", () => {
    // Seven guesses: within Hot/Cold's 12, past Flag's 6.
    const seven: Round = { ...won(), guesses: ["A", "B", "C", "D", "E", "F", "BRA"] };
    expect(currentStreak(withDays({ 1: seven }, "hotcold"), ["hotcold"], 1, "perfect")).toBe(1);
    expect(currentStreak(withDays({ 1: seven }, "flag"), ["flag"], 1, "perfect")).toBe(0);
  });
});

describe("modeStats", () => {
  it("counts finished rounds and wins only", () => {
    expect(modeStats(withDays({ 1: won(), 2: lost(), 3: playing() }), "hotcold")).toEqual({ played: 2, won: 1 });
  });
});
