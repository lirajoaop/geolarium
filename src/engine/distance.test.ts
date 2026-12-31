import { describe, expect, it } from "vitest";
import countries from "../data/countries.json";
import geo from "../../server/internal/geo/geo.json";
import distances from "../data/distances.json";
import { createDistanceLookup, heat, MAX_HEAT_KM } from "./distance";

const km = createDistanceLookup(distances);

describe("distance matrix", () => {
  it("is zero for a country and its land neighbours", () => {
    expect(km("BRA", "BRA")).toBe(0);
    expect(km("BRA", "ARG")).toBe(0);
    expect(km("FRA", "ESP")).toBe(0);
  });

  it("gives every pair, either way round, the distance the daily server has", () => {
    const ids = geo.countries.map((c) => c.id);
    expect(distances.ids).toEqual(ids);
    expect(countries.map((c) => c.id)).toEqual(ids);
    expect(ids.flatMap((a) => ids.map((b) => km(a, b)))).toEqual(geo.km);
  });

  it("measures border to border, so close coasts are close", () => {
    expect(km("FRA", "GBR")).toBeLessThan(100);
    expect(km("BRA", "PRT")).toBeGreaterThan(3000);
  });

  it("keeps the sea between countries the dataset wrongly joins by land", () => {
    expect(km("IND", "LKA")).toBeGreaterThan(20);
    expect(km("IND", "LKA")).toBeLessThan(100);
  });

  it("includes countries drawn as dots", () => {
    expect(km("TUV", "FJI")).toBeGreaterThan(0);
  });

  it("throws on unknown ids", () => {
    expect(() => km("BRA", "XXX")).toThrow();
  });
});

describe("heat", () => {
  it("goes from 1 at the target to 0 far away", () => {
    expect(heat(0)).toBe(1);
    expect(heat(MAX_HEAT_KM)).toBe(0);
    expect(heat(MAX_HEAT_KM * 2)).toBe(0);
    expect(heat(500)).toBeGreaterThan(heat(2000));
  });
});
