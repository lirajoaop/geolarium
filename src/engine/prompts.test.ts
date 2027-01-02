import { describe, expect, it } from "vitest";
import countriesJson from "@/data/countries.json";
import rarityJson from "@/data/rarity.json";
import { RETURN_DAYS } from "./path-daily";
import {
  altitude,
  answerPrompt,
  buildPrompts,
  canReachSummit,
  currentPrompt,
  drawable,
  drawPrompts,
  gradeAnswers,
  isPathOver,
  MAX_ANSWERS,
  MIN_ANSWERS,
  MIN_GAP,
  MIN_RISE_M,
  newPathRound,
  PROMPTS_PER_ROUND,
  rarestAnswer,
  RECENT_PROMPTS,
  SUMMIT_M,
  withRecent,
  type Answer,
  type Prompt,
  type PromptKind,
} from "./prompts";
import { createRng } from "./random";
import type { Country } from "./types";

const countries = countriesJson as Country[];
const rarity = rarityJson as { order: string[]; shifts: Record<string, number> };
const prompts = buildPrompts(countries, rarity);
const prompt = (id: string): Prompt => {
  const found = prompts.find((p) => p.id === id);
  if (!found) throw new Error(`No prompt ${id}`);
  return found;
};
const bandOf = (id: string, countryId: string) => prompt(id).answers.find((a) => a.id === countryId)?.band;

describe("the countries behind the questions", () => {
  it("counts who speaks German and who uses the US dollar, whatever the source calls it", () => {
    expect(prompt("language:deu").answers.map((a) => a.id)).toEqual(expect.arrayContaining(["AUT", "CHE", "DEU"]));
    expect(prompt("currency:USD").answers.map((a) => a.id)).toContain("FSM");
  });
});

describe("the rarity table", () => {
  it("places every country once", () => {
    expect([...rarity.order].sort()).toEqual(countries.map((c) => c.id).sort());
  });

  it("corrects by one band at most", () => {
    for (const shift of Object.values(rarity.shifts)) expect(Math.abs(shift)).toBe(1);
  });
});

describe("gradeAnswers", () => {
  const order = ["A", "B", "C", "D", "E", "F", "G", "H", "I", "J"];

  it("splits the answers evenly, the commonest first", () => {
    const bands = gradeAnswers(["J", "I", "H", "G", "F", "E", "D", "C", "B", "A"], { order, shifts: {} });
    expect(bands.map((a) => a.id)).toEqual(order);
    expect(bands.map((a) => a.band)).toEqual([1, 1, 2, 2, 3, 3, 4, 4, 5, 5]);
  });

  it("grades among the answers of the question, not the whole world", () => {
    expect(gradeAnswers(["F", "G", "H", "I", "J"], { order, shifts: {} }).map((a) => a.band)).toEqual([1, 2, 3, 4, 5]);
  });

  it("applies corrections without leaving the bands", () => {
    const bands = gradeAnswers(order, { order, shifts: { A: -1, C: 1, I: -1, J: 1 } });
    const band = Object.fromEntries(bands.map((a) => [a.id, a.band]));
    expect(band).toMatchObject({ A: 1, C: 3, I: 4, J: 5 });
    expect(bands.map((a) => a.band)).toEqual([1, 1, 2, 2, 3, 3, 4, 4, 5, 5]);
  });

  it("keeps two countries corrected to the same band both in it", () => {
    const bands = gradeAnswers(order, { order, shifts: { G: -1, H: -1 } });
    expect(bands.map((a) => a.id)).toEqual(["A", "B", "C", "D", "H", "G", "E", "F", "I", "J"]);
    expect(bands.slice(4, 6).map((a) => a.band)).toEqual([3, 3]);
  });

  it("gives the place of a corrected country to its neighbour", () => {
    const five = ["A", "B", "C", "D", "E"];
    expect(gradeAnswers(five, { order, shifts: { A: 1 } }).map((a) => a.id)).toEqual(["B", "A", "C", "D", "E"]);
    expect(gradeAnswers(five, { order, shifts: { E: -1 } }).map((a) => a.id)).toEqual(["A", "B", "C", "E", "D"]);
  });

  it("refuses a country the table does not know", () => {
    expect(() => gradeAnswers(["Z"], { order, shifts: {} })).toThrow("Z");
  });
});

describe("buildPrompts", () => {
  it("asks only what has a fair number of answers and one in the top band", () => {
    expect(prompts.length).toBeGreaterThan(100);
    expect(new Set(prompts.map((p) => p.id)).size).toBe(prompts.length);
    for (const { answers } of prompts) {
      expect(answers.length).toBeGreaterThanOrEqual(MIN_ANSWERS);
      expect(answers.length).toBeLessThanOrEqual(MAX_ANSWERS);
      expect(answers[answers.length - 1].band).toBe(5);
    }
  });

  it("spreads the answers of every question evenly over the bands", () => {
    for (const { id, answers } of prompts) {
      const sizes = [1, 2, 3, 4, 5].map((band) => answers.filter((a) => a.band === band).length);
      expect(Math.min(...sizes), id).toBeGreaterThan(0);
      expect(Math.max(...sizes) - Math.min(...sizes), id).toBeLessThanOrEqual(1);
    }
  });

  it("moves a corrected country by exactly one band wherever it is an answer", () => {
    for (const { id, answers } of prompts) {
      const plain = gradeAnswers(answers.map((a) => a.id), { ...rarity, shifts: {} });
      for (const [country, shift] of Object.entries(rarity.shifts)) {
        const before = plain.find((a) => a.id === country)?.band;
        if (before) expect(bandOf(id, country), `${country} in ${id}`).toBe(Math.min(5, Math.max(1, before + shift)));
      }
    }
  });

  it("fills the common band of the CFA franc and asks about the borders of Colombia", () => {
    expect(bandOf("currency:XOF", "CIV")).toBe(1);
    expect(bandOf("currency:XOF", "BFA")).toBe(2);
    expect(bandOf("border:COL", "ECU")).toBe(5);
  });

  it("takes France as a neighbour of Brazil, not as South American", () => {
    expect(bandOf("border:BRA", "FRA")).toBe(1);
    expect(bandOf("border:FRA", "BRA")).toBeDefined();
    expect(bandOf("region:South America", "FRA")).toBeUndefined();
  });

  it("asks about Europe as a whole, and about the parts of other continents", () => {
    const europe = new Set(countries.filter((c) => c.region === "Europe").map((c) => c.subregion));
    expect(prompts.filter((p) => p.kind === "region" && europe.has(p.value))).toEqual([]);
    expect(bandOf("region:Europe", "HRV")).toBeDefined();
    expect(bandOf("region:Western Africa", "GHA")).toBeDefined();
  });

  it("keeps Sri Lanka an island", () => {
    expect(bandOf("island", "LKA")).toBeDefined();
    expect(bandOf("border:IND", "LKA")).toBeUndefined();
  });

  it("does not take every note Zimbabwe accepts for its currency", () => {
    expect(bandOf("currency:EUR", "ZWE")).toBeUndefined();
    expect(bandOf("currency:EUR", "PRT")).toBeDefined();
  });

  it("never lists the country asked about among the answers", () => {
    for (const p of prompts) expect(p.answers.some((a) => a.id === p.value)).toBe(false);
  });

  it("carries the approved corrections", () => {
    expect(bandOf("region:Africa", "BFA")).toBe(2);
    expect(bandOf("language:spa", "PAN")).toBe(4);
    expect(bandOf("region:Western Asia", "QAT")).toBe(4);
    expect(bandOf("currency:EUR", "VAT")).toBe(4);
    expect(bandOf("region:Europe", "MCO")).toBe(3);
    expect(bandOf("region:South America", "PRY")).toBe(5);
  });
});

describe("the comparisons too close to call", () => {
  const isUndrawn = (id: string) => prompt(id).undrawn === true;

  it("are marked below the gap, not at it", () => {
    // Each of the first five is asked about; the other countries only answer.
    const areas = [98, 100, 102, 103, 206, 300, 400, 500, 600, 700];
    const some = countries.slice(0, areas.length).map((c, i) => ({ ...c, areaKm2: areas[i], population: areas[i] * 1000 }));
    for (const kind of ["larger", "populous"]) {
      const asked = buildPrompts(some, rarity).filter((p) => p.kind === kind);
      expect(asked.map((p) => [p.value, p.undrawn])).toEqual([
        [some[0].id, undefined], // more than 2% below the next
        [some[1].id, undefined], // 2% from both
        [some[2].id, true], // less than 1% below the next
        [some[3].id, true], // less than 1% above the last
        [some[4].id, undefined],
      ]);
    }
  });

  it("in height, are marked up to 50 m below the next one or level with it, whatever is below", () => {
    const heights = [100, 150, 201, 201, 260, 400, 500, 600, 700, 800];
    const some = countries.slice(0, heights.length).map((c, i) => ({ ...c, highestM: heights[i] }));
    const asked = buildPrompts(some, rarity).filter((p) => p.kind === "higher");
    expect(asked.map((p) => [p.value, p.undrawn])).toEqual([
      [some[0].id, true], // 50 m
      [some[1].id, undefined], // 51 m
      [some[2].id, true], // level with the next
      [some[3].id, true],
      [some[4].id, undefined], // 59 m above the last
    ]);
  });

  it("depend on the next country up and on the one below", () => {
    // Sudan and South Korea, one right above the other.
    expect(isUndrawn("populous:SDN")).toBe(true);
    expect(isUndrawn("populous:KOR")).toBe(true);
    expect(isUndrawn("larger:TCD")).toBe(true);
    expect(isUndrawn("larger:FRA")).toBe(false);
  });

  it("are every one in the data, and no other question", () => {
    const close = prompts.filter(({ kind, value }) => {
      if (kind === "higher") {
        const mine = countries.find((c) => c.id === value)!.highestM;
        return countries.some((c) => c.id !== value && c.highestM >= mine && c.highestM <= mine + MIN_RISE_M);
      }
      if (kind !== "larger" && kind !== "populous") return false;
      const field = kind === "larger" ? "areaKm2" : "population";
      const sorted = countries.map((c) => ({ id: c.id, of: c[field] })).sort((a, b) => a.of - b.of);
      const at = sorted.findIndex((c) => c.id === value);
      return [sorted[at - 1], sorted[at + 1]].some((c) => Math.abs(c.of - sorted[at].of) < MIN_GAP * sorted[at].of);
    });
    expect(prompts.filter((p) => p.undrawn)).toEqual(close);
    expect(drawable(prompts)).toEqual(prompts.filter((p) => !close.includes(p)));
  });

  it("leave enough of each kind for a daily list of its own", () => {
    for (const kind of ["larger", "populous"]) {
      expect(drawable(prompts).filter((p) => p.kind === kind).length, kind).toBeGreaterThanOrEqual(RETURN_DAYS);
    }
  });
});

describe("the questions on relief", () => {
  it("take the highest point anywhere in the country, islands included", () => {
    expect(bandOf("higher:MAR", "ESP")).toBeUndefined();
    expect(bandOf("higher:LSO", "ESP")).toBeDefined(); // Teide, in Tenerife
    expect(bandOf("higher:CHL", "ARG")).toBeDefined();
  });

  it("are 56, and 31 of them may be drawn", () => {
    const higher = prompts.filter((p) => p.kind === "higher");
    expect([higher.length, drawable(higher).length]).toEqual([56, 31]);
  });
});

describe("the questions on one fact", () => {
  const idsOf = (trait: string) => prompt(`trait:${trait}`).answers.map((a) => a.id);

  it("are eight, all of them drawn", () => {
    const traits = prompts.filter((p) => p.kind === "trait");
    expect(Object.fromEntries(traits.map((p) => [p.value, p.answers.length]))).toEqual({
      "one-neighbour": 17,
      "seven-neighbours": 19,
      "three-languages": 21,
      "under-a-million": 38,
      crowded: 30,
      sparse: 14,
      "outnumbers-neighbours": 12,
      "below-sea": 20,
    });
    expect(drawable(traits)).toHaveLength(8);
  });

  it("count the languages official in the whole country, not every one listed", () => {
    expect(idsOf("three-languages")).toEqual(expect.arrayContaining(["BDI", "MLI", "CHE", "ZAF", "LSO", "MLT"]));
    for (const id of ["BLZ", "COD", "COG", "NAM", "NOR", "IND", "IRQ", "AFG", "MUS", "ESP", "PER"]) expect(idsOf("three-languages")).not.toContain(id);
  });

  it("take a country for larger than its neighbours only from three neighbours up", () => {
    expect(idsOf("outnumbers-neighbours")).toContain("BRA");
    expect(idsOf("outnumbers-neighbours")).not.toContain("USA");
    expect(idsOf("outnumbers-neighbours")).not.toContain("RUS");
  });
});

describe("drawPrompts", () => {
  it("draws five kinds, new questions every time, over many rounds in a row", () => {
    const rng = createRng(7);
    let recent: string[] = [];
    for (let i = 0; i < 500; i++) {
      const round = drawPrompts(prompts, recent, rng);
      expect(new Set(round.map((p) => p.kind)).size).toBe(PROMPTS_PER_ROUND);
      expect(round.filter((p) => p.kind === "larger" || p.kind === "higher").length).toBeLessThanOrEqual(1);
      expect(round.filter((p) => recent.includes(p.id))).toEqual([]);
      expect(round.filter((p) => p.undrawn)).toEqual([]);
      recent = withRecent(recent, round);
      expect(recent.length).toBeLessThanOrEqual(RECENT_PROMPTS);
    }
  });

  it("repeats with the same seed", () => {
    const ids = (seed: number) => drawPrompts(prompts, [], createRng(seed)).map((p) => p.id);
    expect(ids(3)).toEqual(ids(3));
    expect(ids(3)).not.toEqual(ids(4));
  });

  const kinds: PromptKind[] = ["language", "currency", "border", "region", "landlocked"];
  const few: Prompt[] = kinds.map((kind) => ({ id: kind, kind, value: "", answers: [] }));

  it("brings recent questions back when there is nothing else to ask", () => {
    expect(drawPrompts(few, kinds, createRng(1)).map((p) => p.id).sort()).toEqual([...kinds].sort());
  });

  it("never draws an undrawn question, not even to fill a round", () => {
    const four = few.map((p, i): Prompt => (i ? p : { ...p, undrawn: true }));
    expect(() => drawPrompts(four, [], createRng(1))).toThrow("4 kinds");
  });

  it("refuses to draw from too few kinds", () => {
    expect(() => drawPrompts(few.slice(1), [], createRng(1))).toThrow("4 kinds");
  });
});

describe("a round", () => {
  const answers: Answer[] = [1, 2, 3, 4, 5].map((band) => ({ id: `R${band}`, band: band as Answer["band"] }));
  const asked = (n: number): Prompt => ({ id: `border:${n}`, kind: "border", value: `${n}`, answers });
  const start = newPathRound([asked(1), asked(2), asked(3), asked(4), asked(5)]);

  it("moves on after each answer, right or wrong", () => {
    const round = answerPrompt(answerPrompt(start, "R4"), "nope");
    expect(round.answers).toEqual([
      { countryId: "R4", band: 4 },
      { countryId: "nope", band: null },
    ]);
    expect(currentPrompt(round)?.id).toBe("border:3");
    expect(start.answers).toEqual([]);
  });

  it("takes a country once a round, even a wrong one", () => {
    const round = answerPrompt(start, "nope");
    expect(answerPrompt(round, "nope")).toBe(round);
  });

  it("ends after the last question", () => {
    const over = ["R1", "R2", "R3", "R4", "R5"].reduce(answerPrompt, start);
    expect(isPathOver(over)).toBe(true);
    expect(answerPrompt(over, "other")).toBe(over);
  });

  it("points to the rarest answer not used yet", () => {
    expect(rarestAnswer(asked(1), start)?.id).toBe("R5");
    expect(rarestAnswer(asked(1), answerPrompt(start, "R5"))?.id).toBe("R4");
  });
});

describe("canReachSummit", () => {
  const prompt = (id: string, ...rarest: string[]): Prompt => ({
    id,
    kind: "border",
    value: id,
    answers: [{ id: "COMMON", band: 1 }, ...rarest.map((country) => ({ id: country, band: 5 as const }))],
  });

  it("needs a different country of the rarest for each question", () => {
    expect(canReachSummit([prompt("a", "X", "Y"), prompt("b", "X")])).toBe(true);
    expect(canReachSummit([prompt("a", "X"), prompt("b", "X")])).toBe(false);
    expect(canReachSummit([prompt("a", "X", "Y"), prompt("b", "X", "Y"), prompt("c", "Y", "X")])).toBe(false);
  });
});

describe("altitude", () => {
  const got = (...bands: (Answer["band"] | null)[]) => altitude(bands.map((band, i) => ({ countryId: `${i}`, band })));

  it("goes from the sea to the summit", () => {
    expect(got()).toBe(0);
    expect(got(null, null)).toBe(0);
    expect(got(5, 5, 5, 5, 5)).toBe(SUMMIT_M);
  });

  it("gives every band the same climb", () => {
    expect(got(1)).toBe(354);
    expect(got(5)).toBe(1770);
    expect(got(1, 4)).toBe(got(5));
  });
});
