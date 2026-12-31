import { describe, expect, it } from "vitest";
import { CONTENT } from "@/content";
import { articleOf, PT_BARE } from "@/data/articles";
import rarityJson from "@/data/rarity.json";
import { buildPrompts, type Prompt, type Rarity } from "@/engine/prompts";
import { countries, countryIds, getCountry } from "./game-data";
import { inSentence, questionText, whyNot } from "./question-text";

const prompts = buildPrompts(countries, rarityJson as Rarity);
const byId = new Map(prompts.map((p) => [p.id, p]));
const ask = (id: string, locale: "pt" | "en" = "pt") => questionText(byId.get(id)!, locale);
const why = (id: string, country: string, locale: "pt" | "en" = "pt") => whyNot(byId.get(id)!, getCountry(country), locale);

describe("articles", () => {
  it("cover every country in Portuguese, once", () => {
    const bare = PT_BARE.split(" ");
    expect(countryIds.filter((id) => bare.includes(id) === (articleOf(id, "pt") !== null))).toEqual([]);
    expect(bare.filter((id) => !countryIds.includes(id))).toEqual([]);
  });

  it("go before the name", () => {
    expect(["BRA", "FRA", "USA", "PHL", "PRT"].map((id) => inSentence(getCountry(id), "pt"))).toEqual([
      "o Brasil",
      "a França",
      "os Estados Unidos",
      "as Filipinas",
      "Portugal",
    ]);
    expect(["NLD", "BRA"].map((id) => inSentence(getCountry(id), "en"))).toEqual(["the Netherlands", "Brazil"]);
  });
});

describe("question text", () => {
  it("words every question of the data in both languages, each one differently", () => {
    for (const locale of ["pt", "en"] as const) {
      const texts = prompts.map((p) => questionText(p, locale));
      expect(texts.filter((text) => /undefined|null/.test(text))).toEqual([]);
      expect(new Set(texts).size).toBe(prompts.length);
    }
  });

  it("reads as a sentence", () => {
    expect(ask("border:BRA")).toBe("Um país que faz fronteira com o Brasil");
    expect(ask("larger:FRA")).toBe("Um país com mais área que a França");
    expect(ask("currency:XOF")).toBe("Um país que usa o franco CFA da África Ocidental");
    expect(ask("region:South America")).toBe("Um país da América do Sul");
    expect(ask("language:spa", "en")).toBe("A country where Spanish is spoken");
  });
});

describe("why not", () => {
  it("says something of every country that is wrong, in both languages", () => {
    const wrong = (p: Prompt) => countries.filter((c) => !p.answers.some((a) => a.id === c.id));
    for (const p of prompts) {
      for (const country of wrong(p)) {
        for (const locale of ["pt", "en"] as const) expect(whyNot(p, country, locale)).not.toMatch(/undefined|null|: \./);
      }
    }
  });

  it("gives the data of the country", () => {
    expect(why("landlocked", "PER")).toBe("Tem saída para o mar.");
    expect(why("island", "PRT")).toBe("Faz fronteira com a Espanha.");
    expect(why("region:South America", "CUB")).toBe("Região: Caribe.");
    expect(why("region:South America", "HRV")).toBe("Região: Europa.");
    expect(why("currency:EUR", "ZWE")).toBe(CONTENT.pt.path.fact.foreignCurrencies);
  });
});

describe("territories", () => {
  it("explain every border of France across the ocean", () => {
    expect(Object.keys(CONTENT.pt.path.territories)).toEqual(Object.keys(CONTENT.en.path.territories));
    expect(byId.get("border:BRA")!.answers.map((a) => a.id)).toContain("FRA");
    expect(byId.get("border:FRA")!.answers.map((a) => a.id)).toEqual(expect.arrayContaining(["BRA", "SUR"]));
  });
});
