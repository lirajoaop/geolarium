import { describe, expect, it } from "vitest";
import distances from "../data/distances.json";
import { createDistanceLookup, heat, MAX_HEAT_KM } from "./distance";
import { roundScore } from "./scoring";

const km = createDistanceLookup(distances);

describe("distance matrix", () => {
  it("is zero for a country and its land neighbours", () => {
    expect(km("BRA", "BRA")).toBe(0);
    expect(km("BRA", "ARG")).toBe(0);
    expect(km("FRA", "ESP")).toBe(0);
  });

  it("is symmetric", () => {
    expect(km("JPN", "BRA")).toBe(km("BRA", "JPN"));
  });

  it("measures border to border, so close coasts are close", () => {
    expect(km("FRA", "GBR")).toBeLessThan(100);
    expect(km("BRA", "PRT")).toBeGreaterThan(3000);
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

describe("roundScore", () => {
  it("subtracts wrong guesses and hints, never below zero", () => {
    expect(roundScore(0, 0)).toBe(1000);
    expect(roundScore(2, 1)).toBe(650);
    expect(roundScore(50, 5)).toBe(0);
  });
});
