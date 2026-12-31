import { describe, expect, it } from "vitest";
import countries from "../data/countries.json";
import type { Country, Locale } from "./types";

const all = countries as Country[];
const locales: Locale[] = ["pt", "en"];
const byId = (id: string) => all.find((c) => c.id === id)!;

describe("generated language and currency names", () => {
  it("names every language and currency in PT and EN, never as the raw code", () => {
    for (const locale of locales) {
      const raw = all.flatMap((c) =>
        [...c.languages, ...c.currencies]
          .filter((item) => !item.name[locale] || item.name[locale] === item.code)
          .map((item) => `${c.id} ${item.code}`),
      );
      expect(raw, `raw codes in ${locale}`).toEqual([]);
    }
  });

  it("names the codes phone browsers left raw", () => {
    const paraguay = byId("PRY");
    expect(paraguay.languages.map((l) => l.name.pt)).toContain("guarani");
    expect(paraguay.currencies[0].name.pt).toBe("Guarani paraguaio");
  });

  it("names the money in use today, with no years after it", () => {
    const names = (id: string) => byId(id).currencies.map((c) => c.name.pt);
    expect(names("SLE")).toEqual(["Leone de Serra Leoa"]);
    expect(names("BGR")).toEqual(["Euro"]);
    expect(names("CUB")).toEqual(["Peso cubano"]);
    expect(names("ZWE")).toContain("Ouro zimbabueano");
    expect(names("ZWE")).not.toContain("Bônus do Zimbábue");
    const dated = all.filter((c) => c.currencies.some((currency) => /\d{4}/.test(currency.name.pt + currency.name.en)));
    expect(dated.map((c) => c.id)).toEqual([]);
  });

  it("uses the hand-written names where Intl has none", () => {
    expect(byId("LUX").languages.find((l) => l.code === "ltz")?.name.pt).toBe("luxemburguês");
    expect(byId("ZAF").languages.find((l) => l.code === "nbl")?.name.en).toBe("South Ndebele");
    expect(byId("TUV").currencies.find((c) => c.code === "TVD")?.name.pt).toBe("Dólar tuvaluano");
  });
});
