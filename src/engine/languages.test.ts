import { describe, expect, it } from "vitest";
import countries from "../data/countries.json";
import { languageName } from "./languages";
import type { Country, Locale } from "./types";

const codes = [...new Set((countries as Country[]).flatMap((c) => c.languages))].sort();
const locales: Locale[] = ["pt", "en"];

describe("languageName", () => {
  it("names every language code used by the 197 countries, in PT and EN", () => {
    for (const locale of locales) {
      const raw = codes.filter((code) => languageName(code, locale) === code);
      expect(raw, `raw codes in ${locale}`).toEqual([]);
    }
  });

  it("names the codes that Intl misses or leaves as code", () => {
    expect(languageName("ltz", "pt")).toBe("luxemburguês");
    expect(languageName("lb", "pt")).toBe("luxemburguês");
    expect(languageName("nbl", "en")).toBe("South Ndebele");
    expect(languageName("zdj", "en")).toBe("Comorian");
  });

  it("returns the code for an unknown code", () => {
    expect(languageName("zzz", "pt")).toBe("zzz");
  });
});
