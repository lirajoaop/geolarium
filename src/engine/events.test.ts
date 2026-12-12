import { describe, expect, it } from "vitest";
import {
  boxStep,
  dailyEventId,
  deriveCards,
  isEvent,
  isPracticeOnly,
  legacyEvents,
  mergeEvents,
  type AnswerEvent,
  type Origin,
} from "./events";
import type { Card } from "./leitner";
import { cardKey, emptyProgress, migrate, saveDailyRound, serializeProgress } from "./progress";
import type { Round } from "./round";
import { stamp } from "./test-stamp";
import { saveTrainingAnswer } from "./training";

const answer = (day: number, correct: boolean, origin: Origin = "practice", countryId = "BRA"): AnswerEvent => ({
  kind: "answer",
  ...stamp(),
  day,
  countryId,
  facet: "flag",
  origin,
  correct,
});

const won: Round = { target: "BRA", guesses: ["BRA"], status: "won", hints: 0 };

describe("deriveCards", () => {
  it("replays Leitner: up a box per right answer, back to 1 on a miss", () => {
    const cards = deriveCards([answer(1, true), answer(2, true), answer(4, true)]);
    expect(cards[cardKey("BRA", "flag")]).toEqual({ box: 3, due: 8 });
    expect(deriveCards([answer(1, true), answer(2, true), answer(4, false)])[cardKey("BRA", "flag")]).toEqual({
      box: 1,
      due: 5,
    });
  });

  it("enters daily and free wins at box 2, practice at box 1", () => {
    expect(deriveCards([answer(1, true, "daily")])[cardKey("BRA", "flag")].box).toBe(2);
    expect(deriveCards([answer(1, true, "free")])[cardKey("BRA", "flag")].box).toBe(2);
    expect(deriveCards([answer(1, true, "practice")])[cardKey("BRA", "flag")].box).toBe(1);
  });

  it("replays by day, whatever the order of the log", () => {
    const events = [answer(1, true), answer(2, true), answer(3, false)];
    expect(deriveCards([...events].reverse())).toEqual(deriveCards(events));
  });
});

describe("mergeEvents", () => {
  it("joins two devices' logs and keeps one copy of the same daily", () => {
    const daily = { ...answer(5, true, "daily"), id: dailyEventId("flag", 5) };
    const a = [answer(1, false), daily];
    const b = [answer(3, true), { ...daily, at: daily.at + 1000 }];
    const merged = mergeEvents(a, b);
    expect(merged.map((e) => e.day)).toEqual([1, 3, 5]);
    expect(deriveCards(merged)[cardKey("BRA", "flag")]).toEqual({ box: 3, due: 9 });
  });
});

describe("atlas answers", () => {
  it("move a new or due card like practice", () => {
    expect(deriveCards([answer(1, true, "atlas")])["BRA:flag"]).toEqual({ box: 1, due: 2 });
    expect(deriveCards([answer(1, true, "atlas"), answer(2, true, "atlas")])["BRA:flag"]).toEqual({ box: 2, due: 4 });
    expect(deriveCards([answer(1, true, "daily"), answer(3, false, "atlas")])["BRA:flag"]).toEqual({ box: 1, due: 4 });
  });

  it("are only practice on a card that is not due yet, right or wrong", () => {
    const events = [answer(1, true, "daily"), answer(2, true, "atlas"), answer(2, false, "atlas")];
    expect(deriveCards(events)["BRA:flag"]).toEqual({ box: 2, due: 3 });
    expect(boxStep(events, "BRA", "flag")).toEqual({ from: 2, to: 2 });
  });

  it("follow the replay order, so a merged log decides by the day each answer was given", () => {
    // The daily win is due on day 3: the day 2 answer is practice, the day 3 one moves the card.
    const events = [answer(3, true, "atlas"), answer(1, true, "daily"), answer(2, true, "atlas")];
    expect(deriveCards(events)["BRA:flag"]).toEqual({ box: 3, due: 7 });
  });

  it("is a rule of the atlas only", () => {
    expect(isPracticeOnly({ box: 2, due: 5 }, "atlas", 4)).toBe(true);
    expect(isPracticeOnly({ box: 2, due: 5 }, "atlas", 5)).toBe(false);
    expect(isPracticeOnly(undefined, "atlas", 4)).toBe(false);
    expect(isPracticeOnly({ box: 2, due: 5 }, "practice", 4)).toBe(false);
    expect(isPracticeOnly({ box: 2, due: 5 }, "daily", 4)).toBe(false);
  });
});

describe("boxStep", () => {
  it("tells the box before and after the latest answer", () => {
    const events = [answer(1, true, "daily"), answer(3, true)];
    expect(boxStep(events, "BRA", "flag")).toEqual({ from: 2, to: 3 });
    expect(boxStep(events, "BRA", "flag", events[0].id)).toEqual({ from: 0, to: 2 });
    expect(boxStep(events, "PER", "flag")).toBeNull();
    expect(boxStep(events, "BRA", "flag", "missing")).toBeNull();
  });

  it("shows the drop on a miss", () => {
    expect(boxStep([answer(1, true, "daily"), answer(3, false)], "BRA", "flag")).toEqual({ from: 2, to: 1 });
  });
});

describe("isEvent", () => {
  it("accepts answers and legacy cards, drops anything malformed", () => {
    expect(isEvent(answer(1, true))).toBe(true);
    expect(isEvent(legacyEvents({ "BRA:flag": { box: 3, due: 9 } })[0])).toBe(true);
    expect(isEvent({ ...answer(1, true), origin: "guess" })).toBe(false);
    expect(isEvent({ ...answer(1, true), facet: "shape" })).toBe(false);
    expect(isEvent({ ...answer(1, true), facet: "capital" })).toBe(false);
    expect(isEvent({ ...answer(1, true), day: 1.5 })).toBe(false);
    expect(isEvent({ ...legacyEvents({ "BRA:flag": { box: 3, due: 9 } })[0], box: 9 })).toBe(false);
    expect(isEvent(null)).toBe(false);
  });
});

describe("legacyEvents", () => {
  it("drops cards of facets the game no longer has", () => {
    const events = legacyEvents({ "BRA:flag": { box: 2, due: 9 }, "BRA:capital": { box: 3, due: 9 } });
    expect(events.map((e) => e.facet)).toEqual(["flag"]);
  });
});

describe("migrate from version 1", () => {
  const v1Cards: Record<string, Card> = {
    "BRA:flag": { box: 1, due: 11 },
    "BRA:location": { box: 2, due: 12 },
    "JPN:flag": { box: 4, due: 30 },
    "PER:location": { box: 5, due: 40 },
  };
  const v1 = { version: 1, daily: { hotcold: {}, flag: { 10: won } }, cards: v1Cards };

  it("turns every card into a legacy event that replays to the same card", () => {
    const progress = migrate(v1);
    expect(progress.version).toBe(2);
    expect(progress.cards).toEqual(v1Cards);
    expect(progress.events).toHaveLength(4);
    expect(progress.events.every((e) => e.kind === "legacy")).toBe(true);
    expect(progress.daily.flag[10]).toEqual(won);
  });

  it("dates each legacy event on the day of its last review", () => {
    const days = Object.fromEntries(migrate(v1).events.map((e) => [cardKey(e.countryId, e.facet), e.day]));
    expect(days).toEqual({ "BRA:flag": 10, "BRA:location": 10, "JPN:flag": 22, "PER:location": 24 });
  });

  it("keeps playing on top of migrated cards", () => {
    const p = saveTrainingAnswer(migrate(v1), { countryId: "JPN", facet: "flag" }, true, 30, stamp());
    expect(p.cards[cardKey("JPN", "flag")]).toEqual({ box: 5, due: 46 });
    expect(boxStep(p.events, "JPN", "flag")).toEqual({ from: 4, to: 5 });
  });

  it("drops malformed v1 cards", () => {
    const progress = migrate({ ...v1, cards: { "BRA:flag": { box: "x" }, "PER:flag": { box: 2, due: 5 } } });
    expect(Object.keys(progress.cards)).toEqual(["PER:flag"]);
  });
});

describe("saving version 2", () => {
  it("stores the log without the cards and reads it back the same", () => {
    const p = saveTrainingAnswer(saveDailyRound(emptyProgress(), "flag", 10, won, 1), { countryId: "BRA", facet: "flag" }, true, 12, stamp());
    const saved = JSON.parse(JSON.stringify(serializeProgress(p)));
    expect(saved.cards).toBeUndefined();
    expect(migrate(saved)).toEqual(p);
  });

  it("logs a daily round once, under its day's id", () => {
    let p = saveDailyRound(emptyProgress(), "flag", 10, won, 1);
    p = saveDailyRound({ ...p, daily: { ...p.daily, flag: {} } }, "flag", 10, won, 2);
    expect(p.events.map((e) => e.id)).toEqual([dailyEventId("flag", 10)]);
  });

  it("logs only the answer fields of a practice item", () => {
    const item = { countryId: "BRA", facet: "flag" as const, box: 3 };
    const p = saveTrainingAnswer(emptyProgress(), item, true, 12, { id: "x", at: 1 });
    expect(p.events).toEqual([
      { kind: "answer", id: "x", at: 1, day: 12, countryId: "BRA", facet: "flag", origin: "practice", correct: true },
    ]);
  });

  it("drops malformed events", () => {
    const progress = migrate({ version: 2, daily: {}, events: [answer(1, true), { kind: "answer" }, 3] });
    expect(progress.events).toHaveLength(1);
  });
});
