import { describe, expect, it } from "vitest";
import countries from "../data/countries.json";
import { EXTRA_ALIASES } from "../data/aliases";
import { createCountrySearch, normalize } from "./search";
import type { Country } from "./types";

const search = createCountrySearch(countries as Country[], EXTRA_ALIASES);

describe("normalize", () => {
  it("drops case, accents and punctuation", () => {
    expect(normalize("  Côte d'Ivoire ")).toBe("cote d ivoire");
    expect(normalize("SÃO TOMÉ")).toBe("sao tome");
  });
});

describe("find", () => {
  it.each([
    ["brasil", "BRA"],
    ["Brazil", "BRA"],
    ["eua", "USA"],
    ["Holanda", "NLD"],
    ["paises baixos", "NLD"],
    ["Côte d'Ivoire", "CIV"],
    ["costa do marfim", "CIV"],
    ["alemanha", "DEU"],
    ["Germany", "DEU"],
  ])("accepts %s as %s", (query, id) => {
    expect(search.find(query)?.id).toBe(id);
  });

  it("rejects partial names", () => {
    expect(search.find("bras")).toBeUndefined();
  });
});

describe("PT-BR spelling", () => {
  it.each([
    ["KEN", "Quênia", "Quénia"],
    ["POL", "Polônia", "Polónia"],
    ["ROU", "Romênia", "Roménia"],
    ["ARM", "Armênia", "Arménia"],
    ["EST", "Estônia", "Estónia"],
    ["LVA", "Letônia", "Letónia"],
    ["MCO", "Mônaco", "Mónaco"],
    ["MKD", "Macedônia do Norte", "Macedónia do Norte"],
    ["SVN", "Eslovênia", "Eslovénia"],
    ["YEM", "Iêmen", "Iémen"],
    ["PER", "Peru", "Perú"],
    ["CZE", "Tchéquia", "Chéquia"],
    ["BHR", "Barein", "Bahrein"],
    ["BWA", "Botsuana", "Botswana"],
    ["DJI", "Djibuti", "Djibouti"],
    ["MWI", "Malaui", "Malawi"],
    ["NLD", "Países Baixos", "Holanda"],
    ["PNG", "Papua-Nova Guiné", "Papua Nova Guiné"],
    ["TKM", "Turcomenistão", "Turquemenistão"],
  ])("%s is named %s and still accepts %s", (id, ptBr, ptPt) => {
    const country = countries.find((c) => c.id === id) as Country;
    expect(country.name.pt).toBe(ptBr);
    expect(search.find(ptBr)?.id).toBe(id);
    expect(search.find(ptPt)?.id).toBe(id);
  });

  it.each([
    ["SWZ", "Essuatíni", "Eswatini", "Suazilândia"],
    ["CPV", "Cabo Verde", "Cabo Verde", "Cape Verde"],
  ])("%s uses its current name and still accepts the old one", (id, pt, en, old) => {
    const country = countries.find((c) => c.id === id) as Country;
    expect(country.name).toEqual({ pt, en });
    expect(search.find(old)?.id).toBe(id);
  });

  it("suggests the PT-BR name", () => {
    expect(search.suggest("quên", "pt").map((c) => c.name.pt)).toContain("Quênia");
  });
});

describe("suggest", () => {
  it("lists full-name prefix matches before word matches", () => {
    const ids = search.suggest("guin", "pt", 10).map((c) => c.id);
    expect(ids.slice(0, 3)).toEqual(expect.arrayContaining(["GIN", "GNB", "GNQ"]));
    expect(ids).toContain("PNG"); // "Papua-Nova Guiné" matches on a later word
  });

  it("offers at most three countries", () => {
    expect(search.suggest("guin", "pt")).toHaveLength(3);
  });

  it("waits for the third letter", () => {
    expect(search.suggest("gu", "pt")).toEqual([]);
    expect(search.suggest("irã", "pt").map((c) => c.id)).toContain("IRN");
  });

  it("returns nothing for an empty query", () => {
    expect(search.suggest("  ", "en")).toEqual([]);
  });
});
