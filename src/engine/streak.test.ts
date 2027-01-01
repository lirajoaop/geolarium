import { describe, expect, it } from "vitest";
import { NO_DAYS, type PathDay, type PathDays } from "./path-days";
import { emptyProgress, saveDailyRound } from "./progress";
import { playerStreak } from "./streak";

const climb = (bands: PathDay["bands"]): PathDay => ({
  prompts: ["a", "b", "c", "d", "e"],
  answers: bands.map((_, i) => `${i}`),
  bands,
  flown: bands.length,
});
const RIGHT = climb([1, 2, 3, 1, 5]);
const MISSED = climb([1, null, 3, 1, 5]);
const climbs = (days: PathDays["days"]): PathDays => ({ ...NO_DAYS, days });
const won = { target: "BRA", guesses: ["BRA"], status: "won" as const, hints: 0 };

describe("the streak of the player", () => {
  it("grows with the climb alone, misses and all", () => {
    expect(playerStreak(emptyProgress(), climbs({ 1: RIGHT, 2: MISSED, 3: RIGHT, 4: RIGHT }), 4)).toEqual({ current: 4, best: 4, perfect: 2 });
  });

  it("waits for the end of the climb", () => {
    const days = climbs({ 3: RIGHT, 4: climb([1, 2]) });
    expect(playerStreak(emptyProgress(), days, 4)).toEqual({ current: 1, best: 1, perfect: 1 });
    expect(playerStreak(emptyProgress(), days, 5).current).toBe(0);
  });

  it("joins the climb and the other daily challenges", () => {
    const progress = saveDailyRound(emptyProgress(), "flag", 2, won, 0);
    expect(playerStreak(progress, climbs({ 1: RIGHT, 3: MISSED }), 3)).toEqual({ current: 3, best: 3, perfect: 2 });
    expect(playerStreak(progress, NO_DAYS, 3)).toEqual({ current: 1, best: 1, perfect: 1 });
  });
});
