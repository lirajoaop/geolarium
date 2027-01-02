import { describe, expect, it } from "vitest";
import countriesJson from "@/data/countries.json";
import rarityJson from "@/data/rarity.json";
import { dailyPrompts, RETURN_DAYS } from "./path-daily";
import { buildPrompts, canReachSummit, drawable, PROMPTS_PER_ROUND, type Rarity } from "./prompts";
import type { Country } from "./types";

const prompts = buildPrompts(countriesJson as Country[], rarityJson as Rarity);
const ids = drawable(prompts).map((p) => p.id);
/** 21 January 2028, whose first draw can't reach the summit. */
const CHANGED = 750;
const kindOf = (id: string) => id.split(":")[0];
/** Area and relief share one place of the day, and the kinds with few questions another. */
const LISTS = [["border"], ["region"], ["populous"], ["larger", "higher"], ["language", "currency", "landlocked", "island", "trait"]];
const YEARS = 3 * 365;
/** Far enough to have several days whose first draw can't reach the summit. */
const FAR = 20 * 365;
const rounds = Array.from({ length: FAR }, (_, day) => dailyPrompts(prompts, day));
const allDays = rounds.map((round) => round.map((p) => p.id));
const days = allDays.slice(0, YEARS);

describe("the questions of the day", () => {
  it("are the same for everyone, whatever the order of the data", () => {
    for (const day of [400, CHANGED]) expect(dailyPrompts([...prompts].reverse(), day).map((p) => p.id)).toEqual(days[day]);
  });

  it("are five of different kinds", () => {
    for (const round of allDays) expect(new Set(round.map(kindOf)).size).toBe(PROMPTS_PER_ROUND);
  });

  it("are one of each list, so never on area and on relief", () => {
    const listOf = (id: string) => LISTS.findIndex((kinds) => kinds.includes(kindOf(id)));
    for (const round of allDays) expect(round.map(listOf).sort()).toEqual([0, 1, 2, 3, 4]);
  });

  it("never come back before their time, also from one turn of a list to the next", () => {
    const last = new Map<string, number>();
    allDays.forEach((round, day) => {
      for (const id of round) {
        expect(day - (last.get(id) ?? -Infinity), `${id} on day ${day}`).toBeGreaterThanOrEqual(RETURN_DAYS);
        last.set(id, day);
      }
    });
  });

  it("always let a perfect climb reach the summit", () => {
    expect(rounds.flatMap((round, day) => (canReachSummit(round) ? [] : [day]))).toEqual([]);
  });

  it("change one question of a day whose first draw can't reach it", () => {
    // The rarest answer in Central Asia and around Uzbekistan is the same one, Turkmenistan.
    const drawn = ["region:Central Asia", "larger:LBY", "border:UZB", "populous:MLI", "trait:under-a-million"];
    expect(canReachSummit(drawn.map((id) => prompts.find((p) => p.id === id)!))).toBe(false);
    expect(days[CHANGED].filter((id, i) => id !== drawn[i])).toHaveLength(1);
  });

  it("rarely were asked in the ten days before", () => {
    const asked = (id: string, day: number) => days.slice(Math.max(0, day - 10), day).some((round) => round.includes(id));
    const repeated = days.flatMap((round, day) => round.filter((id) => asked(id, day)));
    expect(repeated.length / days.flat().length).toBeLessThan(0.02);
  });

  it("bring every question sooner or later, and every kind in every place of the round", () => {
    expect(new Set(days.flat())).toEqual(new Set(ids));
    for (const kind of new Set(ids.map(kindOf))) {
      const places = new Set(days.map((round) => round.findIndex((id) => kindOf(id) === kind)));
      expect([0, 1, 2, 3, 4].every((place) => places.has(place)), kind).toBe(true);
    }
  });

  it("leave out the ones that are not to be drawn", () => {
    const undrawn = new Set(prompts.filter((p) => p.undrawn).map((p) => p.id));
    expect(undrawn.size).toBeGreaterThan(0);
    for (let day = 0; day < 400; day++) {
      const round = dailyPrompts(prompts, day).map((p) => p.id);
      expect(round).toEqual(days[day]);
      expect(round.filter((id) => undrawn.has(id))).toEqual([]);
    }
  });

  it("never make the same round twice in three years", () => {
    expect(new Set(days.map((round) => [...round].sort().join())).size).toBe(YEARS);
  });

  it("refuse data that can't fill a day", () => {
    const without = (kind: string) => prompts.filter((p) => p.kind !== kind);
    expect(() => dailyPrompts(without("region"), 0)).toThrow("Only 4 lists");
    // Without these, the kinds that share a list have too few questions for it.
    const few = prompts.filter((p) => p.kind !== "currency" && p.kind !== "trait");
    expect(() => dailyPrompts(few, 0)).toThrow("Only 4 lists");
  });

  // The Go service is checked against the same file. After a change of the questions, `npx vitest run -u` writes it again.
  it("match the days the server is tested with", async () => {
    // The first days, the end of the first turn of each list (after 19 days, 22, 26 and, for two of them, 59), the end of a year, two days whose first draw can't reach the summit and far ahead.
    const from = (first: number, length: number) => Array.from({ length }, (_, i) => first + i);
    const sample = [...from(0, 30), ...from(57, 4), ...from(363, 4), CHANGED, 1263, 10_000, 10_001];
    const lines = sample.map((day) => `    ${JSON.stringify({ day, ids: allDays[day] ?? dailyPrompts(prompts, day).map((p) => p.id) })}`).join(",\n");
    await expect(`{\n  "questions": ${JSON.stringify([...ids].sort())},\n  "days": [\n${lines}\n  ]\n}\n`).toMatchFileSnapshot(
      "../../server/internal/daily/testdata/climb-days.json",
    );
  });
});
