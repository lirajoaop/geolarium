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
    expect(ask("populous:FRA")).toBe("Um país com mais habitantes que a França");
    expect(ask("populous:FRA", "en")).toBe("A country with more inhabitants than France");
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

  it("says how many people live in both countries, in words", () => {
    expect(why("populous:BRA", "URY")).toBe("Tem 3,4 milhões de habitantes, contra 212,8 milhões.");
    expect(why("populous:BRA", "URY", "en")).toBe("It has 3.4 million inhabitants, against 212.8 million.");
    expect(why("populous:BRA", "VAT")).toBe("Tem 800 habitantes, contra 212,8 milhões.");
    expect(why("populous:BRA", "VAT", "en")).toBe("It has 800 inhabitants, against 212.8 million.");
  });

  it("words a population of any size", () => {
    const asked: Prompt = { id: "populous:IND", kind: "populous", value: "IND", answers: [] };
    const inhabitants = (population: number, locale: "pt" | "en") =>
      whyNot(asked, { ...getCountry("URY"), population }, locale).match(/^(?:Tem|It has) (.+), /)![1];
    const sizes = [800, 82_904, 999_960, 1_999_000, 38_430_770, 1_000_000_000, 1_406_585_000, 2_100_000_000];
    expect(sizes.map((n) => inhabitants(n, "pt"))).toEqual([
      "800 habitantes",
      "82,9 mil habitantes",
      "1 milhão de habitantes",
      "2 milhões de habitantes",
      "38,4 milhões de habitantes",
      "1 bilhão de habitantes",
      "1,4 bilhão de habitantes",
      "2,1 bilhões de habitantes",
    ]);
    expect(sizes.map((n) => inhabitants(n, "en"))).toEqual([
      "800 inhabitants",
      "82.9 thousand inhabitants",
      "1 million inhabitants",
      "2 million inhabitants",
      "38.4 million inhabitants",
      "1 billion inhabitants",
      "1.4 billion inhabitants",
      "2.1 billion inhabitants",
    ]);
  });

  it("tells two populations apart, however close", () => {
    expect(why("populous:KOR", "SDN")).toBe("Tem 51,66 milhões de habitantes, contra 51,68 milhões.");
    // The country asked about, given as the answer.
    expect(why("populous:KOR", "KOR")).toBe("Tem 51,7 milhões de habitantes, contra 51,7 milhões.");
    for (const p of prompts.filter(({ kind }) => kind === "populous")) {
      for (const { id } of countries.filter((c) => c.id !== p.value && !p.answers.some((a) => a.id === c.id))) {
        const [mine, theirs] = why(p.id, id, "en").match(/[\d.]+ ?[a-z]*illion|[\d.]+/g)!;
        expect(mine, `${id} in ${p.id}`).not.toBe(theirs);
      }
    }
  });

  it("cuts a long list short when asked to be brief, and nothing else", () => {
    const brief = (id: string, country: string, locale: "pt" | "en" = "pt") => whyNot(byId.get(id)!, getCountry(country), locale, true);
    expect(brief("language:fra", "ZAF")).toBe("Idiomas: africâner, inglês, ndebele do sul e mais 8.");
    expect(brief("language:fra", "ZWE", "en")).toBe("Languages: Barwe, English, Kalanga, and 12 more.");
    expect(brief("currency:XOF", "ZWE")).toBe("Moeda: Pula botsuanesa, Yuan chinês, Euro e mais 6.");
    expect(brief("language:spa", "COD")).toBe(why("language:spa", "COD"));
    expect(brief("populous:BRA", "URY")).toBe(why("populous:BRA", "URY"));
    expect(why("language:fra", "ZAF")).toBe("Idiomas: africâner, inglês, ndebele do sul, soto setentrional, soto do sul, suázi, tswana, tsonga, venda, xhosa e zulu.");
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
