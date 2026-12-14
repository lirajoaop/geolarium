import { INTERVALS, isDue, MAX_BOX, review, type Card } from "./leitner";
import { FACETS, type Facet } from "./types";

/**
 * The player's history as an append-only log. Cards (and later XP, discovery and
 * titles) are derived by replaying it, so two devices can merge their logs by
 * event id and recompute everything.
 */

/** Where an answer came from. Daily and free wins within the limit enter at box 2. */
export type Origin = "daily" | "free" | "practice" | "atlas";

const ORIGINS: readonly Origin[] = ["daily", "free", "practice", "atlas"];

/** Unique id and wall-clock time of an event, supplied by the caller. */
export type Stamp = { id: string; at: number };

type Base = Stamp & {
  /** Daily index the event counts for (see `daily.ts`). */
  day: number;
  countryId: string;
  facet: Facet;
};

/** One answer about a country's facet. */
export type AnswerEvent = Base & { kind: "answer"; origin: Origin; correct: boolean };

/** A card carried over from a version 1 save, whose history was not kept. */
export type LegacyEvent = Base & { kind: "legacy"; box: number; due: number };

export type ProgressEvent = AnswerEvent | LegacyEvent;

/** A correct daily or free answer puts the card in this box at least. */
export const WIN_WITHIN_LIMIT_BOX = 2;

const MIN_BOX: Record<Origin, number> = { daily: WIN_WITHIN_LIMIT_BOX, free: WIN_WITHIN_LIMIT_BOX, practice: 1, atlas: 1 };

export const cardKey = (countryId: string, facet: Facet) => `${countryId}:${facet}`;

/** Id of the event a daily round produces: the same on every device, so it is never counted twice. */
export const dailyEventId = (mode: string, day: number) => `daily:${mode}:${day}`;

/**
 * True when an answer is only practice and leaves its card as it was: an
 * atlas answer on a card that is not due yet. Every other answer moves it.
 */
export function isPracticeOnly(card: Card | undefined, origin: Origin, day: number): boolean {
  return origin === "atlas" && !isDue(card, day);
}

/** The card after one event. */
export function applyEvent(card: Card | undefined, event: ProgressEvent): Card {
  if (event.kind === "legacy") return { box: event.box, due: event.due };
  if (card && isPracticeOnly(card, event.origin, event.day)) return card;
  return review(card, event.correct, event.day, MIN_BOX[event.origin]);
}

/** Replay order: by day, then by time, then by id so every device agrees. */
export function compareEvents(a: ProgressEvent, b: ProgressEvent): number {
  return a.day - b.day || a.at - b.at || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

/** Every card as the log leaves it. */
export function deriveCards(events: readonly ProgressEvent[]): Record<string, Card> {
  const cards: Record<string, Card> = {};
  for (const event of [...events].sort(compareEvents)) {
    const key = cardKey(event.countryId, event.facet);
    cards[key] = applyEvent(cards[key], event);
  }
  return cards;
}

/** Union of two logs by id; the first copy of an id wins. */
export function mergeEvents(a: readonly ProgressEvent[], b: readonly ProgressEvent[]): ProgressEvent[] {
  const seen = new Set<string>();
  return [...a, ...b].filter((e) => !seen.has(e.id) && seen.add(e.id)).sort(compareEvents);
}

/** Box of a card before and after one event. */
export type BoxStep = { from: number; to: number };

/**
 * The box move an event made on its card: `from` is 0 when the card was new.
 * Without an id it is the latest event of that card. Null if there is none.
 */
export function boxStep(
  events: readonly ProgressEvent[],
  countryId: string,
  facet: Facet,
  eventId?: string,
): BoxStep | null {
  const own = events.filter((e) => e.countryId === countryId && e.facet === facet).sort(compareEvents);
  const index = eventId === undefined ? own.length - 1 : own.findIndex((e) => e.id === eventId);
  if (index < 0) return null;
  let card: Card | undefined;
  for (const event of own.slice(0, index)) card = applyEvent(card, event);
  return { from: card?.box ?? 0, to: applyEvent(card, own[index]).box };
}

/**
 * Turns version 1 cards into legacy events. The day of the last review is
 * recovered from the due date, so the replay gives back the same cards.
 * Cards of facets the game no longer has are dropped.
 */
export function legacyEvents(cards: Readonly<Record<string, Card>>): LegacyEvent[] {
  const known = Object.entries(cards).filter(([key]) => FACETS.includes(key.split(":")[1] as Facet));
  return known.map(([key, card]) => {
    const [countryId, facet] = key.split(":");
    return {
      kind: "legacy",
      id: `legacy:${key}`,
      at: 0,
      day: card.due - INTERVALS[card.box - 1],
      countryId,
      facet: facet as Facet,
      box: card.box,
      due: card.due,
    };
  });
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;
const isInt = (v: unknown): v is number => Number.isInteger(v);

/** True for an event as saved; anything malformed is dropped on load. */
export function isEvent(v: unknown): v is ProgressEvent {
  if (
    !isObject(v) ||
    typeof v.id !== "string" ||
    typeof v.at !== "number" ||
    !isInt(v.day) ||
    typeof v.countryId !== "string" ||
    !FACETS.includes(v.facet as Facet)
  ) {
    return false;
  }
  if (v.kind === "answer") return ORIGINS.includes(v.origin as Origin) && typeof v.correct === "boolean";
  if (v.kind === "legacy") return isInt(v.box) && v.box >= 1 && v.box <= MAX_BOX && isInt(v.due);
  return false;
}
