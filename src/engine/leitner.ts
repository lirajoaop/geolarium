/**
 * Leitner spaced repetition: each (country, facet) card sits in a box from 1
 * to 5. A right answer moves it up a box and spaces the next review out; a
 * wrong one sends it back to box 1, due tomorrow.
 */
export type Card = { box: number; due: number };

export const MAX_BOX = 5;
/** Days until the next review, indexed by box - 1. */
export const INTERVALS = [1, 2, 4, 8, 16] as const;
/** From this box on, the facet counts as mastered on the player's atlas. */
export const MASTERED_BOX = 4;

/** A right answer moves the card up a box, to at least `minBox`. */
export function review(card: Card | undefined, correct: boolean, today: number, minBox = 1): Card {
  if (!correct) return { box: 1, due: today + INTERVALS[0] };
  const box = Math.min(MAX_BOX, Math.max(minBox, (card?.box ?? 0) + 1));
  return { box, due: today + INTERVALS[box - 1] };
}

export function isDue(card: Card | undefined, today: number): boolean {
  return card === undefined || card.due <= today;
}

export function isMastered(card: Card | undefined): boolean {
  return card !== undefined && card.box >= MASTERED_BOX;
}
