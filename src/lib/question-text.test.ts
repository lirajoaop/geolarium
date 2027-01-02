import { describe, expect, it } from "vitest";
import { CONTENT } from "@/content";
import { articleOf, PT_BARE } from "@/data/articles";
import rarityJson from "@/data/rarity.json";
import { buildPrompts, densityOf, type Prompt, type Rarity } from "@/engine/prompts";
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
    expect(ask("higher:JPN")).toBe("Um país cujo ponto mais alto é mais alto que o do Japão");
    expect(ask("higher:USA")).toBe("Um país cujo ponto mais alto é mais alto que o dos Estados Unidos");
    expect(ask("higher:TWN")).toBe("Um país cujo ponto mais alto é mais alto que o de Taiwan");
    expect(ask("higher:USA", "en")).toBe("A country whose highest point is higher than that of the United States");
    expect(ask("trait:below-sea")).toBe("Um país com terras mais de 20 m abaixo do nível do mar");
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

  const wrongIn = (id: string) => countries.filter((c) => !byId.get(id)!.answers.some((a) => a.id === c.id));
  /** The number a reason gives, of every country that is wrong: "Tem 286 habitantes por km²." */
  const numbersOf = (id: string) => wrongIn(id).map((c) => Number(why(id, c.id, "en").replace(/,(?=\d{3})/g, "").match(/[\d.]+/)?.[0]));

  it("says how high both countries go", () => {
    expect(why("higher:JPN", "BRA")).toBe("Seu ponto mais alto tem 2.995 m, contra 3.776 m.");
    expect(why("higher:JPN", "BRA", "en")).toBe("Its highest point is 2,995 m, against 3,776 m.");
    for (const p of prompts.filter(({ kind }) => kind === "higher")) {
      const asked = getCountry(p.value).highestM;
      for (const mine of numbersOf(p.id)) expect(mine, p.id).toBeLessThanOrEqual(asked);
    }
  });

  it("counts the neighbours", () => {
    expect(why("trait:one-neighbour", "CUB")).toBe("Não tem fronteira terrestre.");
    expect(why("trait:one-neighbour", "ESP")).toBe("Faz fronteira com 4 países.");
    expect(why("trait:seven-neighbours", "PRT")).toBe("Faz fronteira com um só país.");
    expect(why("trait:seven-neighbours", "PRT", "en")).toBe("It borders only one country.");
    for (const { id, borders } of wrongIn("trait:seven-neighbours")) {
      const told = why("trait:seven-neighbours", id, "en");
      expect(told.includes("no land border") ? 0 : told.includes("only one") ? 1 : Number(told.match(/\d+/)![0]), id).toBe(borders.length);
    }
  });

  it("names a neighbour with more people, or says there are too few neighbours", () => {
    expect(why("trait:outnumbers-neighbours", "BEL")).toBe("Tem menos habitantes que a Alemanha, país vizinho.");
    expect(why("trait:outnumbers-neighbours", "MEX", "en")).toBe("It has fewer inhabitants than the United States, its neighbour.");
    expect(why("trait:outnumbers-neighbours", "USA")).toBe("Faz fronteira com 2 países.");
    for (const country of wrongIn("trait:outnumbers-neighbours").filter((c) => c.borders.length >= 3)) {
      const named = country.borders.map(getCountry).filter((c) => why("trait:outnumbers-neighbours", country.id).includes(` ${inSentence(c, "pt")},`));
      expect(named.some((c) => c.population > country.population), country.id).toBe(true);
    }
  });

  it("gives a population and a density on the wrong side of the limit, rounded as they are", () => {
    expect(why("trait:under-a-million", "URY")).toBe("Tem 3,4 milhões de habitantes.");
    expect(why("trait:crowded", "GBR")).toBe("Tem 286 habitantes por km².");
    expect(why("trait:sparse", "MCO", "en")).toBe("It has 18,981 inhabitants per km².");
    for (const country of wrongIn("trait:under-a-million")) expect(why("trait:under-a-million", country.id, "en")).toMatch(/[mb]illion inhabitants/);
    expect(Math.max(...numbersOf("trait:crowded"))).toBeLessThan(300);
    expect(Math.min(...numbersOf("trait:crowded"))).toBeGreaterThan(1);
    expect(Math.min(...numbersOf("trait:sparse"))).toBeGreaterThan(10);
    expect(wrongIn("trait:crowded").every((c) => densityOf(c) <= 300)).toBe(true);
  });

  it("places the lowest point above the sea, at its level or below it", () => {
    expect(why("trait:below-sea", "AND")).toBe("Seu ponto mais baixo fica 840 m acima do nível do mar.");
    expect(why("trait:below-sea", "LSO")).toBe("Seu ponto mais baixo fica 1.400 m acima do nível do mar.");
    expect(why("trait:below-sea", "BRA")).toBe("Seu ponto mais baixo fica no nível do mar.");
    expect(why("trait:below-sea", "DEU")).toBe("Seu ponto mais baixo fica 3,5 m abaixo do nível do mar.");
    expect(why("trait:below-sea", "AUS", "en")).toBe("Its lowest point is 15 m below sea level.");
    for (const { id, lowestM } of wrongIn("trait:below-sea")) {
      const told = why("trait:below-sea", id, "en").replace(",", "");
      expect(told, id).toMatch(lowestM === 0 ? /is at sea/ : lowestM > 0 ? / above sea/ : / below sea/);
      if (lowestM) expect(Number(told.match(/[\d.]+/)![0]), id).toBe(Math.abs(lowestM));
      expect(lowestM).toBeGreaterThanOrEqual(-20);
    }
  });

  it("says a country has no three official languages", () => {
    expect(why("trait:three-languages", "NOR")).toBe("Não tem três idiomas oficiais em nível nacional.");
    expect(wrongIn("trait:three-languages").some((c) => c.threeOfficialLanguages)).toBe(false);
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
