import { describe, expect, it } from "vitest";
import distances from "../data/distances.json";
import { challengeNumber, dailyCountryId, dateKey, dayIndex, msUntilNextDay } from "./daily";
import { createRng, hashString, shuffle } from "./random";

const ids = distances.ids;

describe("random", () => {
  it("is deterministic for the same seed", () => {
    const a = createRng(hashString("seed"));
    const b = createRng(hashString("seed"));
    expect([a(), a(), a()]).toEqual([b(), b(), b()]);
  });

  it("shuffles into a permutation without losing items", () => {
    const result = shuffle(ids, createRng(42));
    expect(result).toHaveLength(ids.length);
    expect(new Set(result)).toEqual(new Set(ids));
  });
});

describe("dateKey", () => {
  it("turns the day over at midnight in Brasília, not UTC", () => {
    // 02:00 UTC on Dec 9 is still 23:00 on Dec 8 in São Paulo (UTC-3).
    expect(dateKey(new Date("2026-12-09T02:00:00Z"))).toBe("2026-12-08");
    expect(dateKey(new Date("2026-12-09T03:00:00Z"))).toBe("2026-12-09");
  });
});

describe("dayIndex", () => {
  it("counts days from the epoch across month and year boundaries", () => {
    expect(dayIndex("2026-01-01")).toBe(0);
    expect(dayIndex("2026-02-01")).toBe(31);
    expect(dayIndex("2027-01-01")).toBe(365);
    expect(dayIndex("2025-12-31")).toBe(-1);
  });
});

describe("dailyCountryId", () => {
  it("gives everyone the same country for the same day and mode", () => {
    expect(dailyCountryId(ids, "hotcold", 340)).toBe(dailyCountryId([...ids].reverse(), "hotcold", 340));
  });

  it("never repeats a country within one cycle", () => {
    const cycle = Array.from({ length: ids.length }, (_, day) => dailyCountryId(ids, "flag", day));
    expect(new Set(cycle).size).toBe(ids.length);
  });

  it("picks different sequences for different modes", () => {
    const week = (mode: "hotcold" | "flag") =>
      Array.from({ length: 7 }, (_, day) => dailyCountryId(ids, mode, day));
    expect(week("hotcold")).not.toEqual(week("flag"));
  });

  it("works for days before the epoch", () => {
    expect(ids).toContain(dailyCountryId(ids, "flag", -5));
  });
});

describe("msUntilNextDay", () => {
  it("counts down to midnight in Brasília", () => {
    // 23:30 in São Paulo is 02:30 UTC the next day.
    expect(msUntilNextDay(new Date("2026-12-09T02:30:00Z"))).toBe(30 * 60 * 1000);
    expect(msUntilNextDay(new Date("2026-12-09T03:00:00Z"))).toBe(24 * 60 * 60 * 1000);
    expect(msUntilNextDay(new Date("2026-12-09T02:59:59.999Z"))).toBe(1);
  });

  it("counts a day that daylight saving makes shorter or longer", () => {
    const hour = 60 * 60 * 1000;
    // Brasília, 2018: clocks went forward at midnight on November 4 and back at midnight on February 18.
    expect(msUntilNextDay(new Date("2018-11-04T03:00:00Z"))).toBe(23 * hour);
    expect(msUntilNextDay(new Date("2018-02-17T02:00:00Z"))).toBe(25 * hour);
  });
});

describe("challengeNumber", () => {
  it("numbers the epoch day as challenge 1", () => {
    expect(challengeNumber(dayIndex("2026-01-01"))).toBe(1);
  });
});
