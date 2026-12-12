import { describe, expect, it } from "vitest";
import data from "../data/countries.json";
import { capitalAnswer, CHOICE_COUNT, choiceOptions, pickFindTarget, saveAtlasAnswer } from "./atlas-play";
import { boxStep } from "./events";
import { dailyTargets } from "./free-play";
import { emptyProgress } from "./progress";
import { createRng } from "./random";
import { stamp } from "./test-stamp";
import type { Country } from "./types";

const countries = data as Country[];
const byId = (id: string) => countries.find((c) => c.id === id) as Country;
const ids = countries.map((c) => c.id);
const TODAY = 400;

describe("choiceOptions", () => {
  it("gives the target and three other countries, each once", () => {
    for (let seed = 0; seed < 50; seed++) {
      const options = choiceOptions(countries, byId("BRA"), "flag", createRng(seed));
      expect(options).toHaveLength(CHOICE_COUNT);
      expect(new Set(options).size).toBe(CHOICE_COUNT);
      expect(options).toContain("BRA");
    }
  });

  it("takes the others from the same subregion first", () => {
    const options = choiceOptions(countries, byId("BRA"), "flag", createRng(1));
    for (const id of options) expect(byId(id).subregion).toBe("South America");
  });

  it("falls back to the region, then anywhere, when the subregion is small", () => {
    const target = countries.find((c) => countries.filter((o) => o.subregion === c.subregion).length === 1);
    if (!target) return;
    const options = choiceOptions(countries, target, "flag", createRng(2));
    expect(options).toHaveLength(CHOICE_COUNT);
    expect(options).toContain(target.id);
  });

  it("never offers the target's capital twice", () => {
    for (const target of countries) {
      const options = choiceOptions(countries, target, "capital", createRng(3));
      const answers = options.map((id) => capitalAnswer(byId(id), "pt"));
      expect(new Set(answers).size).toBe(CHOICE_COUNT);
    }
  });

  it("puts the answer in different places", () => {
    const places = new Set(
      Array.from({ length: 40 }, (_, seed) => choiceOptions(countries, byId("JPN"), "flag", createRng(seed)).indexOf("JPN")),
    );
    expect(places.size).toBe(CHOICE_COUNT);
  });
});

describe("pickFindTarget", () => {
  const rng = () => createRng(7);

  it("never draws today's daily countries", () => {
    const daily = dailyTargets(ids, TODAY);
    for (let seed = 0; seed < 100; seed++) {
      expect(daily.has(pickFindTarget(ids, {}, TODAY, [], createRng(seed)))).toBe(false);
    }
  });

  it("draws a due location card first, lowest box first", () => {
    const cards = {
      "BRA:location": { box: 3, due: TODAY },
      "PER:location": { box: 1, due: TODAY - 2 },
      "CHL:location": { box: 1, due: TODAY + 1 },
      "ARG:flag": { box: 1, due: TODAY },
    };
    expect(pickFindTarget(ids, cards, TODAY, [], rng())).toBe("PER");
  });

  it("then a country whose location was never played", () => {
    const cards = Object.fromEntries(ids.filter((id) => id !== "NZL").map((id) => [`${id}:location`, { box: 2, due: TODAY + 1 }]));
    const target = pickFindTarget(ids, cards, TODAY, [], rng());
    expect(target === "NZL" || dailyTargets(ids, TODAY).has("NZL")).toBe(true);
  });

  it("skips recent countries while others are left", () => {
    const daily = dailyTargets(ids, TODAY);
    const left = ids.find((id) => !daily.has(id)) as string;
    const recent = ids.filter((id) => id !== left);
    expect(pickFindTarget(ids, {}, TODAY, recent, rng())).toBe(left);
  });
});

describe("saveAtlasAnswer", () => {
  it("puts a new country in box 1, right or wrong", () => {
    const right = saveAtlasAnswer(emptyProgress(), "BRA", "capital", true, TODAY, stamp());
    expect(right.cards["BRA:capital"]).toEqual({ box: 1, due: TODAY + 1 });
    expect(right.events[0]).toMatchObject({ origin: "atlas", facet: "capital", correct: true });
    const wrong = saveAtlasAnswer(emptyProgress(), "BRA", "capital", false, TODAY, stamp());
    expect(wrong.cards["BRA:capital"]).toEqual({ box: 1, due: TODAY + 1 });
  });

  it("keeps the box of a card that is not due, and moves it once it is", () => {
    let progress = saveAtlasAnswer(emptyProgress(), "BRA", "flag", true, TODAY, stamp());
    progress = saveAtlasAnswer(progress, "BRA", "flag", true, TODAY, stamp());
    expect(progress.cards["BRA:flag"].box).toBe(1);
    expect(boxStep(progress.events, "BRA", "flag")).toEqual({ from: 1, to: 1 });
    progress = saveAtlasAnswer(progress, "BRA", "flag", true, TODAY + 1, stamp());
    expect(boxStep(progress.events, "BRA", "flag")).toEqual({ from: 1, to: 2 });
  });
});
