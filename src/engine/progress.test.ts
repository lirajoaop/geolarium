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

const won = (target = "BRA"): Round => ({ target, guesses: ["ARG", target], status: "won" });
const lost = (target = "BRA"): Round => ({ target, guesses: [], status: "lost" });
const playing = (target = "BRA"): Round => ({ target, guesses: ["ARG"], status: "playing" });

function withDays(rounds: Record<number, Round>, mode: "hotcold" | "flag" = "hotcold"): Progress {
  return Object.entries(rounds).reduce(
    (p, [day, round]) => saveDailyRound(p, mode, Number(day), round),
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

describe("saveDailyRound", () => {
  it("reviews the mode's facet once, when the round ends", () => {
    let p = saveDailyRound(emptyProgress(), "flag", 10, playing());
    expect(p.cards).toEqual({});
    p = saveDailyRound(p, "flag", 10, won());
    expect(p.cards[cardKey("BRA", "flag")]).toEqual({ box: 1, due: 11 });
    p = saveDailyRound(p, "flag", 10, won());
    expect(p.cards[cardKey("BRA", "flag")].box).toBe(1);
  });

  it("sends a lost country back to box 1", () => {
    const start: Progress = { ...emptyProgress(), cards: { [cardKey("BRA", "location")]: { box: 3, due: 0 } } };
    const p = saveDailyRound(start, "hotcold", 10, lost());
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
    const p = saveDailyRound(withDays({ 9: won() }, "hotcold"), "flag", 10, won());
    expect(currentStreak(p, ["hotcold", "flag"], 10)).toBe(2);
    expect(currentStreak(p, ["hotcold"], 10)).toBe(1);
  });

  it("finds the longest run ever", () => {
    expect(bestStreak(withDays({ 1: won(), 2: won(), 3: won(), 5: won(), 6: won() }), ["hotcold"])).toBe(3);
    expect(bestStreak(emptyProgress(), ["hotcold"])).toBe(0);
  });
});

describe("modeStats", () => {
  it("counts finished rounds and wins only", () => {
    expect(modeStats(withDays({ 1: won(), 2: lost(), 3: playing() }), "hotcold")).toEqual({ played: 2, won: 1 });
  });
});
