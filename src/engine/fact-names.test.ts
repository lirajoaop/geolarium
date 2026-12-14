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

  it("uses the hand-written names where Intl has none", () => {
    expect(byId("LUX").languages.find((l) => l.code === "ltz")?.name.pt).toBe("luxemburguês");
    expect(byId("ZAF").languages.find((l) => l.code === "nbl")?.name.en).toBe("South Ndebele");
    expect(byId("TUV").currencies.find((c) => c.code === "TVD")?.name.pt).toBe("Dólar tuvaluano");
  });
});
