import type { Stamp } from "./events";
import { isDue, type Card } from "./leitner";
import { appendEvent, type Progress } from "./progress";
import { hashString } from "./random";
import type { Facet } from "./types";

/**
 * Practice mode: the cards whose Leitner review is due come back, lowest box
 * first. Only cards the player has already met are reviewed, so practice is
 * fed by what the daily modes put in the deck, misses first in box 1.
 */

/** Facets practice can ask about; capital joins when it gets its own questions. */
export const TRAINABLE_FACETS: readonly Facet[] = ["flag", "location"];

export type TrainingItem = { countryId: string; facet: Facet; box: number };

function parseKey(key: string): { countryId: string; facet: Facet } {
  const [countryId, facet] = key.split(":");
  return { countryId, facet: facet as Facet };
}

/**
 * Due cards of the given facets, lowest box first, then the most overdue.
 * Ties are shuffled by the day, so the order is stable within a day and
 * flags and places mix instead of going in alphabetical order.
 */
export function trainingQueue(
  cards: Readonly<Record<string, Card>>,
  today: number,
  facets: readonly Facet[],
): TrainingItem[] {
  return Object.entries(cards)
    .filter(([key, card]) => facets.includes(parseKey(key).facet) && isDue(card, today))
    .map(([key, card]) => ({ key, card, tie: hashString(`${key}:${today}`) }))
    .sort((a, b) => a.card.box - b.card.box || a.card.due - b.card.due || a.tie - b.tie)
    .map(({ key, card }) => ({ ...parseKey(key), box: card.box }));
}

/** Records a practice answer: right moves the card up a box, wrong sends it back to box 1. */
export function saveTrainingAnswer(
  progress: Progress,
  item: Pick<TrainingItem, "countryId" | "facet">,
  correct: boolean,
  today: number,
  stamp: Stamp,
): Progress {
  const { countryId, facet } = item;
  return appendEvent(progress, { kind: "answer", ...stamp, day: today, countryId, facet, origin: "practice", correct });
}

/** The next day with reviews after today, and how many come due that day; null without cards. */
export function nextReview(
  cards: Readonly<Record<string, Card>>,
  today: number,
  facets: readonly Facet[],
): { day: number; count: number } | null {
  const upcoming = Object.entries(cards)
    .filter(([key, card]) => facets.includes(parseKey(key).facet) && card.due > today)
    .map(([, card]) => card.due);
  if (upcoming.length === 0) return null;
  const day = Math.min(...upcoming);
  return { day, count: upcoming.filter((d) => d === day).length };
}
