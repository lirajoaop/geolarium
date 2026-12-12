import { describe, expect, it } from "vitest";
import { isMastered, MASTERED_BOX, type Card } from "./leitner";
import { cardKey, emptyProgress, saveDailyRound, type Progress } from "./progress";
import type { Round } from "./round";
import { nextReview, saveTrainingAnswer, trainingQueue } from "./training";
import type { Facet } from "./types";
import { stamp } from "./test-stamp";

const TRAINABLE: Facet[] = ["flag", "location"];
const lost = (target: string): Round => ({ target, guesses: ["ARG"], status: "lost", hints: 0 });
const won = (target: string): Round => ({ target, guesses: [target], status: "won", hints: 0 });

describe("trainingQueue", () => {
  it("is empty for a new player", () => {
    expect(trainingQueue({}, 10, TRAINABLE)).toEqual([]);
  });

  it("brings back a daily miss the next day, not before", () => {
    const p = saveDailyRound(emptyProgress(), "flag", 10, lost("BRA"), 0);
    expect(trainingQueue(p.cards, 10, TRAINABLE)).toEqual([]);
    expect(trainingQueue(p.cards, 11, TRAINABLE)).toEqual([{ countryId: "BRA", facet: "flag", box: 1 }]);
    expect(trainingQueue(p.cards, 30, TRAINABLE)).toHaveLength(1);
  });

  it("puts the lowest boxes first, then the most overdue", () => {
    const cards: Record<string, Card> = {
      [cardKey("JPN", "flag")]: { box: 3, due: 5 },
      [cardKey("BRA", "location")]: { box: 1, due: 9 },
      [cardKey("PER", "flag")]: { box: 1, due: 7 },
      [cardKey("FRA", "flag")]: { box: 2, due: 20 },
    };
    expect(trainingQueue(cards, 10, TRAINABLE).map((i) => i.countryId)).toEqual(["PER", "BRA", "JPN"]);
  });

  it("keeps only the facets practice can ask about", () => {
    const cards = { [cardKey("BRA", "capital")]: { box: 1, due: 0 }, [cardKey("BRA", "flag")]: { box: 1, due: 0 } };
    expect(trainingQueue(cards, 10, TRAINABLE).map((i) => i.facet)).toEqual(["flag"]);
  });

  it("shuffles ties by day but keeps the order within a day", () => {
    const cards = Object.fromEntries(
      ["ARG", "BRA", "CHL", "PER", "URY", "BOL", "COL", "ECU"].map((id) => [cardKey(id, "flag"), { box: 1, due: 0 }]),
    );
    const order = (day: number) => trainingQueue(cards, day, TRAINABLE).map((i) => i.countryId).join();
    expect(order(10)).toBe(order(10));
    expect(new Set([10, 11, 12, 13].map(order)).size).toBeGreaterThan(1);
  });
});

describe("saveTrainingAnswer", () => {
  it("takes a card out of today's queue whether right or wrong", () => {
    let p: Progress = saveDailyRound(emptyProgress(), "hotcold", 10, lost("BRA"), 0);
    const item = trainingQueue(p.cards, 11, TRAINABLE)[0];
    p = saveTrainingAnswer(p, item, false, 11, stamp());
    expect(p.cards[cardKey("BRA", "location")]).toEqual({ box: 1, due: 12 });
    expect(trainingQueue(p.cards, 11, TRAINABLE)).toEqual([]);
  });

  it("masters a missed country after enough right answers on their due days", () => {
    let p = saveDailyRound(emptyProgress(), "flag", 0, lost("BRA"), 0);
    let day = 0;
    for (let i = 0; i < MASTERED_BOX; i++) {
      day = p.cards[cardKey("BRA", "flag")].due;
      expect(trainingQueue(p.cards, day, TRAINABLE)).toHaveLength(1);
      p = saveTrainingAnswer(p, { countryId: "BRA", facet: "flag" }, true, day, stamp());
    }
    expect(isMastered(p.cards[cardKey("BRA", "flag")])).toBe(true);
  });

  it("sends a mastered card back to box 1 on a miss", () => {
    const p: Progress = { ...emptyProgress(), cards: { [cardKey("BRA", "flag")]: { box: 5, due: 10 } } };
    const next = saveTrainingAnswer(p, { countryId: "BRA", facet: "flag" }, false, 10, stamp());
    expect(isMastered(next.cards[cardKey("BRA", "flag")])).toBe(false);
  });
});

describe("nextReview", () => {
  it("is null without cards and finds the next due day otherwise", () => {
    expect(nextReview({}, 10, TRAINABLE)).toBeNull();
    let p = saveDailyRound(emptyProgress(), "flag", 10, won("BRA"), 0);
    p = saveDailyRound(p, "hotcold", 10, lost("PER"), 0);
    expect(nextReview(p.cards, 10, TRAINABLE)).toEqual({ day: 11, count: 1 });
    expect(nextReview(p.cards, 11, TRAINABLE)).toEqual({ day: 12, count: 1 });
    expect(nextReview(p.cards, 12, TRAINABLE)).toBeNull();
  });
});
