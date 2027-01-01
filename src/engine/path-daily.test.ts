import { describe, expect, it } from "vitest";
import countriesJson from "@/data/countries.json";
import rarityJson from "@/data/rarity.json";
import { dailyPromptIds, dailyPrompts, RETURN_DAYS } from "./path-daily";
import { buildPrompts, drawable, PROMPTS_PER_ROUND, type Rarity } from "./prompts";
import type { Country } from "./types";

const prompts = buildPrompts(countriesJson as Country[], rarityJson as Rarity);
const ids = drawable(prompts).map((p) => p.id);
const kindOf = (id: string) => id.split(":")[0];
const YEARS = 3 * 365;
const days = Array.from({ length: YEARS }, (_, day) => dailyPromptIds(ids, day));

describe("the questions of the day", () => {
  it("are the same for everyone, whatever the order of the data", () => {
    expect(dailyPromptIds([...ids].reverse(), 400)).toEqual(days[400]);
    expect(dailyPrompts([...prompts].reverse(), 400).map((p) => p.id)).toEqual(days[400]);
  });

  it("are five of different kinds", () => {
    for (const round of days) expect(new Set(round.map(kindOf)).size).toBe(PROMPTS_PER_ROUND);
  });

  it("never come back before their time, also from one turn of a list to the next", () => {
    const last = new Map<string, number>();
    days.forEach((round, day) => {
      for (const id of round) {
        expect(day - (last.get(id) ?? -Infinity), `${id} on day ${day}`).toBeGreaterThanOrEqual(RETURN_DAYS);
        last.set(id, day);
      }
    });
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
    const without = (kind: string) => ids.filter((id) => kindOf(id) !== kind);
    expect(() => dailyPromptIds(without("region"), 0)).toThrow("Only 4 lists");
    // Without the currencies, the kinds that share a list have too few questions for it.
    expect(() => dailyPromptIds(without("currency"), 0)).toThrow("Only 4 lists");
  });

  // The Go service is checked against the same file. After a change of the questions, `npx vitest run -u` writes it again.
  it("match the days the server is tested with", async () => {
    // The first days, the end of the first turn of each list (after 14 days, 19, 37, 39 and 59), the end of a year and far ahead.
    const from = (first: number, length: number) => Array.from({ length }, (_, i) => first + i);
    const sample = [...from(0, 22), ...from(35, 6), ...from(57, 4), ...from(363, 4), 10_000, 10_001];
    const lines = sample.map((day) => `    ${JSON.stringify({ day, ids: dailyPromptIds(ids, day) })}`).join(",\n");
    await expect(`{\n  "questions": ${JSON.stringify([...ids].sort())},\n  "days": [\n${lines}\n  ]\n}\n`).toMatchFileSnapshot(
      "../../server/internal/daily/testdata/climb-days.json",
    );
  });
});
