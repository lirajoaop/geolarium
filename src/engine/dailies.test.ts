import { describe, expect, it } from "vitest";
import { openDailies } from "./dailies";
import { NO_DAYS, type PathDays } from "./path-days";
import { emptyProgress, type Progress } from "./progress";
import type { Round } from "./round";

const round = (status: Round["status"]): Round => ({ target: "BRA", guesses: ["ARG"], status, hints: 0 });
const climb = (answers: number): PathDays => ({
  version: 1,
  days: { 9: { prompts: [], answers: Array(answers).fill("BRA"), bands: Array(answers).fill(1), flown: answers } },
});
const played = (daily: Partial<Progress["daily"]>): Progress => ({ ...emptyProgress(), daily: { ...emptyProgress().daily, ...daily } });

describe("openDailies", () => {
  it("starts with all of them, The Climb first", () => {
    expect(openDailies(emptyProgress(), NO_DAYS, 9)).toEqual(["path", "hotcold", "flag"]);
  });

  it("keeps the ones begun and drops the ones over, won or lost", () => {
    expect(openDailies(played({ hotcold: { 9: round("playing") }, flag: { 9: round("lost") } }), climb(4), 9)).toEqual(["path", "hotcold"]);
    expect(openDailies(played({ hotcold: { 9: round("won") } }), climb(5), 9)).toEqual(["flag"]);
  });

  it("looks only at the day asked for", () => {
    expect(openDailies(played({ flag: { 9: round("won") } }), climb(5), 10)).toHaveLength(3);
  });
});
