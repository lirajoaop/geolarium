import { describe, expect, it } from "vitest";
import countriesJson from "@/data/countries.json";
import rarityJson from "@/data/rarity.json";
import { dailyPromptIds, dailyPrompts, RETURN_DAYS } from "./path-daily";
import { buildPrompts, PROMPTS_PER_ROUND, type Rarity } from "./prompts";
import type { Country } from "./types";

const prompts = buildPrompts(countriesJson as Country[], rarityJson as Rarity);
const ids = prompts.map((p) => p.id);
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

  it("bring every question sooner or later, and every kind in every place of the round", () => {
    expect(new Set(days.flat())).toEqual(new Set(ids));
    for (const kind of new Set(ids.map(kindOf))) {
      const places = new Set(days.map((round) => round.findIndex((id) => kindOf(id) === kind)));
      expect([0, 1, 2, 3, 4].every((place) => places.has(place)), kind).toBe(true);
    }
  });

  it("never make the same round twice in three years", () => {
    expect(new Set(days.map((round) => [...round].sort().join())).size).toBe(YEARS);
  });

  it("refuse a list with too few kinds", () => {
    expect(() => dailyPromptIds(ids.filter((id) => !["currency", "language"].includes(kindOf(id))), 0)).toThrow("4 kinds");
  });

  // The Go service is checked against the same file. After a change of the questions, `npx vitest run -u` writes it again.
  it("match the days the server is tested with", async () => {
    // The first days, the ends of a turn of each list (56 at 336, 59 at 354, 19 at 361), the end of a year and far ahead.
    const from = (first: number, length: number) => Array.from({ length }, (_, i) => first + i);
    const sample = [...from(0, 14), ...from(334, 4), ...from(352, 20), 10_000, 10_001];
    const lines = sample.map((day) => `    ${JSON.stringify({ day, ids: dailyPromptIds(ids, day) })}`).join(",\n");
    await expect(`{\n  "questions": ${JSON.stringify([...ids].sort())},\n  "days": [\n${lines}\n  ]\n}\n`).toMatchFileSnapshot(
      "../../server/internal/daily/testdata/climb-days.json",
    );
  });
});
