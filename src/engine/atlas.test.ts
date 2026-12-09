import { describe, expect, it } from "vitest";
import { atlasTone, atlasTotals, dailyOutcome, facetCount, facetState } from "./atlas";
import type { Card } from "./leitner";
import { cardKey, type Progress } from "./progress";
import type { Round } from "./round";

const box = (n: number): Card => ({ box: n, due: 0 });

const cards: Record<string, Card> = {
  [cardKey("BRA", "flag")]: box(4),
  [cardKey("BRA", "location")]: box(5),
  [cardKey("BRA", "shape")]: box(2),
  [cardKey("ARG", "flag")]: box(1),
  [cardKey("CHL", "flag")]: box(3),
  [cardKey("CHL", "capital")]: box(4),
};

describe("facetState", () => {
  it("is unseen without a card, learning in boxes 1 to 3 and mastered from box 4", () => {
    expect(facetState(cards, "PER", "flag")).toBe("unseen");
    expect(facetState(cards, "ARG", "flag")).toBe("learning");
    expect(facetState(cards, "CHL", "flag")).toBe("learning");
    expect(facetState(cards, "BRA", "flag")).toBe("mastered");
    expect(facetState(cards, "BRA", "location")).toBe("mastered");
  });
});

describe("atlasTone", () => {
  it("leaves countries never played unpainted", () => {
    expect(atlasTone(cards, "PER", "all")).toBeNull();
    expect(atlasTone(cards, "ARG", "location")).toBeNull();
  });

  it("paints a single facet as learning or mastered", () => {
    expect(atlasTone(cards, "ARG", "flag")).toBe(0);
    expect(atlasTone(cards, "BRA", "flag")).toBe(4);
  });

  it("counts mastered facets when showing all four", () => {
    expect(atlasTone(cards, "ARG", "all")).toBe(0);
    expect(atlasTone(cards, "CHL", "all")).toBe(1);
    expect(atlasTone(cards, "BRA", "all")).toBe(2);
  });
});

describe("counts", () => {
  const ids = ["ARG", "BRA", "CHL", "PER"];

  it("counts mastered and learning countries per facet", () => {
    expect(facetCount(cards, ids, "flag")).toEqual({ mastered: 1, learning: 2 });
    expect(facetCount(cards, ids, "capital")).toEqual({ mastered: 1, learning: 0 });
    expect(facetCount({}, ids, "flag")).toEqual({ mastered: 0, learning: 0 });
  });

  it("totals played countries, mastered facets and fully mastered countries", () => {
    expect(atlasTotals(cards, ids)).toEqual({ played: 3, facetsMastered: 3, countriesMastered: 0 });
    const full = Object.fromEntries((["flag", "location", "shape", "capital"] as const).map((f) => [cardKey("PER", f), box(4)]));
    expect(atlasTotals(full, ids)).toEqual({ played: 1, facetsMastered: 4, countriesMastered: 1 });
  });
});

describe("dailyOutcome", () => {
  const round = (target: string, status: Round["status"]): Round => ({ target, guesses: [], status, hints: 0 });
  const daily: Progress["daily"] = {
    flag: { "10": round("JPN", "lost"), "20": round("PER", "won"), "30": round("ITA", "playing") },
    hotcold: { "12": round("JPN", "won") },
    shape: {},
  };

  it("reads the result of the daily mode that trains the facet", () => {
    expect(dailyOutcome(daily, "JPN", "flag")).toBe("lost");
    expect(dailyOutcome(daily, "JPN", "location")).toBe("won");
    expect(dailyOutcome(daily, "PER", "flag")).toBe("won");
  });

  it("is null for countries never met there and for unfinished rounds", () => {
    expect(dailyOutcome(daily, "PER", "location")).toBeNull();
    expect(dailyOutcome(daily, "ITA", "flag")).toBeNull();
    expect(dailyOutcome(daily, "BRA", "capital")).toBeNull();
  });

  it("keeps the latest finished round when a country came up twice", () => {
    const twice = { ...daily, flag: { "10": round("JPN", "lost"), "300": round("JPN", "won") } };
    expect(dailyOutcome(twice, "JPN", "flag")).toBe("won");
  });
});
