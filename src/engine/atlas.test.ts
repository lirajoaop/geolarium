import { describe, expect, it } from "vitest";
import { atlasScore, atlasTone, atlasTotals, countryBoxes, dailyOutcome, facetBox, facetCount, facetState, MAX_SCORE, paintTone } from "./atlas";
import type { Card } from "./leitner";
import { cardKey, type Progress } from "./progress";
import type { Round } from "./round";

const box = (n: number): Card => ({ box: n, due: 0 });

const cards: Record<string, Card> = {
  [cardKey("BRA", "flag")]: box(4),
  [cardKey("BRA", "location")]: box(5),
  [cardKey("ARG", "flag")]: box(1),
  [cardKey("CHL", "flag")]: box(3),
  [cardKey("CHL", "location")]: box(2),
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

describe("facetBox and countryBoxes", () => {
  it("reads the box, 0 without a card, and caps boxes past mastery at 4", () => {
    expect(facetBox(cards, "PER", "flag")).toBe(0);
    expect(facetBox(cards, "ARG", "flag")).toBe(1);
    expect(facetBox(cards, "CHL", "flag")).toBe(3);
    expect(facetBox(cards, "BRA", "location")).toBe(4);
    expect(countryBoxes(cards, "BRA")).toEqual({ flag: 4, location: 4 });
  });

  it("sums the boxes into a score from 0 to 8", () => {
    expect(MAX_SCORE).toBe(8);
    expect(atlasScore(cards, "PER")).toBe(0);
    expect(atlasScore(cards, "CHL")).toBe(5);
    expect(atlasScore(cards, "BRA")).toBe(8);
  });
});

describe("paintTone", () => {
  const discovered = new Set(["BRA", "PER"]);

  it("leaves a country blank until it is discovered, card or not", () => {
    expect(paintTone(cards, discovered, "ARG", "all")).toBeNull();
    expect(paintTone(cards, discovered, "BRA", "all")).toBe(5);
  });

  it("gives the first tone to one discovered with no card, in no category of its own", () => {
    expect(paintTone(cards, discovered, "PER", "all")).toBe(1);
    expect(paintTone(cards, discovered, "PER", "flag")).toBeNull();
  });
});

describe("atlasTone", () => {
  it("leaves countries never played unpainted", () => {
    expect(atlasTone(cards, "PER", "all")).toBeNull();
    expect(atlasTone(cards, "ARG", "location")).toBeNull();
  });

  it("paints a single facet by its box, with mastery at full tone", () => {
    expect(atlasTone(cards, "ARG", "flag")).toBe(1);
    expect(atlasTone(cards, "CHL", "flag")).toBe(3);
    expect(atlasTone(cards, "BRA", "flag")).toBe(5);
    expect(atlasTone(cards, "BRA", "location")).toBe(5);
  });

  it("paints all facets by score bands", () => {
    const tone = (boxes: [number, number]) => {
      const own: Record<string, Card> = {};
      (["flag", "location"] as const).forEach((f, i) => {
        if (boxes[i]) own[cardKey("X", f)] = box(boxes[i]);
      });
      return atlasTone(own, "X", "all");
    };
    expect([1, 2, 3, 4, 5, 6, 7, 8].map((s) => tone([Math.min(s, 4), Math.max(s - 4, 0)]))).toEqual([1, 1, 2, 2, 3, 3, 4, 5]);
  });

  it("gives a country with every facet in one box that box's single-facet tone", () => {
    for (const n of [1, 2, 3, 4, 5]) {
      const own = Object.fromEntries((["flag", "location"] as const).map((f) => [cardKey("X", f), box(n)]));
      expect(atlasTone(own, "X", "all")).toBe(atlasTone(own, "X", "flag"));
    }
  });
});

describe("counts", () => {
  const ids = ["ARG", "BRA", "CHL", "PER"];

  it("counts mastered and learning countries per facet", () => {
    expect(facetCount(cards, ids, "flag")).toEqual({ mastered: 1, learning: 2 });
    expect(facetCount(cards, ids, "location")).toEqual({ mastered: 1, learning: 1 });
    expect(facetCount({}, ids, "flag")).toEqual({ mastered: 0, learning: 0 });
  });

  it("totals played countries, mastered facets and fully mastered countries", () => {
    expect(atlasTotals(cards, ids)).toEqual({ played: 3, facetsMastered: 2, countriesMastered: 1 });
    const full = Object.fromEntries((["flag", "location"] as const).map((f) => [cardKey("PER", f), box(4)]));
    expect(atlasTotals(full, ids)).toEqual({ played: 1, facetsMastered: 2, countriesMastered: 1 });
  });
});

describe("dailyOutcome", () => {
  const round = (target: string, status: Round["status"]): Round => ({ target, guesses: [], status, hints: 0 });
  const daily: Progress["daily"] = {
    flag: { "10": round("JPN", "lost"), "20": round("PER", "won"), "30": round("ITA", "playing") },
    hotcold: { "12": round("JPN", "won") },
  };

  it("reads the result of the daily mode that trains the facet", () => {
    expect(dailyOutcome(daily, "JPN", "flag")).toBe("lost");
    expect(dailyOutcome(daily, "JPN", "location")).toBe("won");
    expect(dailyOutcome(daily, "PER", "flag")).toBe("won");
  });

  it("is null for countries never met there and for unfinished rounds", () => {
    expect(dailyOutcome(daily, "PER", "location")).toBeNull();
    expect(dailyOutcome(daily, "ITA", "flag")).toBeNull();
    expect(dailyOutcome(daily, "BRA", "location")).toBeNull();
  });

  it("keeps the latest finished round when a country came up twice", () => {
    const twice = { ...daily, flag: { "10": round("JPN", "lost"), "300": round("JPN", "won") } };
    expect(dailyOutcome(twice, "JPN", "flag")).toBe("won");
  });
});
