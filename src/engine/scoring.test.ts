import { describe, expect, it } from "vitest";
import climbCases from "../../server/internal/daily/testdata/climb-points.json";
import sharedCases from "../../server/internal/daily/testdata/points.json";
import { FLAG_GUESS_LIMIT } from "./flag";
import { HOTCOLD_GUESS_LIMIT } from "./hotcold";
import { altitude, type Band } from "./prompts";
import { giveUp, newRound, type Round } from "./round";
import { AT_LIMIT_SCORE, climbScore, FIRST_GUESS_SCORE, MIN_WIN_SCORE, OVERTIME_SCORE, roundScore } from "./scoring";
import type { DailyMode } from "./types";

/** A round won on guess `n` after `hints` hints. */
function wonIn(n: number, hints = 0): Round {
  const misses = Array.from({ length: n - 1 }, (_, i) => `X${i}`);
  return { ...newRound("BRA"), guesses: [...misses, "BRA"], status: "won", hints };
}

const scores = (mode: DailyMode, limit: number) =>
  Array.from({ length: limit }, (_, i) => roundScore(wonIn(i + 1), mode));

describe("roundScore", () => {
  it("gives 1000 for the first guess and 500 on the limit in every mode", () => {
    for (const [mode, limit] of [["hotcold", HOTCOLD_GUESS_LIMIT], ["flag", FLAG_GUESS_LIMIT]] as const) {
      expect(roundScore(wonIn(1), mode)).toBe(FIRST_GUESS_SCORE);
      expect(roundScore(wonIn(limit), mode)).toBe(AT_LIMIT_SCORE);
    }
  });

  it("lets early Hot/Cold guesses cost little and the last ones the most", () => {
    expect(scores("hotcold", HOTCOLD_GUESS_LIMIT)).toEqual([
      1000, 1000, 980, 960, 930, 900, 850, 800, 740, 670, 590, 500,
    ]);
  });

  it("rewards knowing the flag outright: the first misses cost the most", () => {
    expect(scores("flag", FLAG_GUESS_LIMIT)).toEqual([1000, 870, 760, 660, 570, 500]);
  });

  it("starts overtime below the limit and takes 25 per extra guess and 75 per hint", () => {
    const limit = HOTCOLD_GUESS_LIMIT;
    expect(roundScore(wonIn(limit + 1), "hotcold")).toBe(OVERTIME_SCORE);
    expect(roundScore(wonIn(limit + 3), "hotcold")).toBe(350);
    expect(roundScore(wonIn(limit + 3, 2), "hotcold")).toBe(200);
    expect(roundScore(wonIn(FLAG_GUESS_LIMIT + 3, 2), "flag")).toBe(200);
  });

  it("never drops a win below 50", () => {
    expect(roundScore(wonIn(HOTCOLD_GUESS_LIMIT + 6, 4), "hotcold")).toBe(MIN_WIN_SCORE);
    expect(roundScore(wonIn(HOTCOLD_GUESS_LIMIT + 60, 4), "hotcold")).toBe(MIN_WIN_SCORE);
  });

  it("gives nothing to a round given up or still in play", () => {
    const playing = { ...newRound("BRA"), guesses: ["ARG"] };
    expect(roundScore(playing, "hotcold")).toBe(0);
    expect(roundScore(giveUp(playing), "flag")).toBe(0);
  });

  it("agrees with the daily server on every shared case", () => {
    const scored = sharedCases.map((c) => {
      const guesses = Array.from({ length: c.guesses }, (_, i) => `X${i}`);
      const round: Round = { ...newRound("BRA"), guesses, hints: c.hints, status: c.status as Round["status"] };
      return { ...c, points: roundScore(round, c.mode as DailyMode) };
    });
    expect(scored).toEqual(sharedCases);
  });
});

describe("climbScore", () => {
  it("agrees with the daily server on every shared case", () => {
    const scored = climbCases.map(({ bands }) => {
      const height = altitude((bands as (Band | null)[]).map((band) => ({ band })));
      return { bands, height, points: climbScore(height) };
    });
    expect(scored).toEqual(climbCases);
  });
});
