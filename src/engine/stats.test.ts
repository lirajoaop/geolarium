import { describe, expect, it } from "vitest";
import { emptyProgress, saveDailyRound, type Progress } from "./progress";
import type { Round } from "./round";
import { dailyStats } from "./stats";

const guesses = (n: number, target: string) => [...Array.from({ length: n - 1 }, (_, i) => `X${i}`), target];
const wonIn = (n: number, target = "BRA"): Round => ({ target, guesses: guesses(n, target), status: "won", hints: 0 });
const gaveUp = (target = "BRA"): Round => ({ target, guesses: ["ARG"], status: "lost", hints: 0 });
const playing = (target = "BRA"): Round => ({ target, guesses: ["ARG"], status: "playing", hints: 0 });

function withDays(rounds: Record<number, Round>, mode: "hotcold" | "flag"): Progress {
  return Object.entries(rounds).reduce((p, [day, r]) => saveDailyRound(p, mode, Number(day), r, 0), emptyProgress());
}

describe("dailyStats", () => {
  it("is empty before the first round", () => {
    const stats = dailyStats(emptyProgress(), "flag", 10);
    expect(stats).toEqual({
      played: 0,
      won: 0,
      winRate: null,
      distribution: [0, 0, 0, 0, 0, 0],
      overtime: 0,
      gaveUp: 0,
      averageGuesses: null,
      currentStreak: 0,
      bestStreak: 0,
    });
  });

  it("has one bar per guess within the mode's limit", () => {
    expect(dailyStats(emptyProgress(), "hotcold", 1).distribution).toHaveLength(12);
  });

  it("splits wins within the limit by guess, and counts overtime and giving up apart", () => {
    const p = withDays({ 1: wonIn(1), 2: wonIn(3), 3: wonIn(3), 4: wonIn(8), 5: gaveUp(), 6: playing() }, "flag");
    const stats = dailyStats(p, "flag", 6);
    expect(stats.distribution).toEqual([1, 0, 2, 0, 0, 0]);
    expect(stats.overtime).toBe(1);
    expect(stats.gaveUp).toBe(1);
    expect(stats.played).toBe(5);
    expect(stats.won).toBe(4);
    expect(stats.winRate).toBe(80);
  });

  it("averages guesses over every win, overtime included, to one decimal", () => {
    const p = withDays({ 1: wonIn(1), 2: wonIn(2), 3: wonIn(8) }, "flag");
    expect(dailyStats(p, "flag", 3).averageGuesses).toBe(3.7);
  });

  it("keeps streaks per mode", () => {
    const p = withDays({ 1: wonIn(2), 2: wonIn(2), 3: gaveUp(), 4: wonIn(2) }, "hotcold");
    const stats = dailyStats(p, "hotcold", 4);
    expect(stats.currentStreak).toBe(1);
    expect(stats.bestStreak).toBe(2);
    expect(dailyStats(p, "flag", 4).bestStreak).toBe(0);
  });
});
