import { isMastered, MASTERED_BOX, type Card } from "./leitner";
import { cardKey, MODE_FACET, type Progress } from "./progress";
import { FACETS, type DailyMode, type Facet } from "./types";

/**
 * The player's atlas: how much of each country they know, read from their
 * Leitner cards. It can show one facet at a time or all of them together.
 */
export type AtlasView = Facet | "all";

export type FacetState = "unseen" | "learning" | "mastered";

export function facetState(cards: Readonly<Record<string, Card>>, countryId: string, facet: Facet): FacetState {
  const card = cards[cardKey(countryId, facet)];
  if (!card) return "unseen";
  return isMastered(card) ? "mastered" : "learning";
}

/** A facet's box as the atlas shows it: 0 if never played, boxes past mastery count as the mastery box. */
export type AtlasBox = 0 | 1 | 2 | 3 | 4;

export function facetBox(cards: Readonly<Record<string, Card>>, countryId: string, facet: Facet): AtlasBox {
  const card = cards[cardKey(countryId, facet)];
  return card ? (Math.min(card.box, MASTERED_BOX) as AtlasBox) : 0;
}

/** The atlas box of every facet of a country. */
export function countryBoxes(cards: Readonly<Record<string, Card>>, countryId: string): Record<Facet, AtlasBox> {
  return Object.fromEntries(FACETS.map((facet) => [facet, facetBox(cards, countryId, facet)])) as Record<Facet, AtlasBox>;
}

/** The highest score a country can reach: every facet mastered. */
export const MAX_SCORE = FACETS.length * MASTERED_BOX;

/** The sum of a country's atlas boxes, from 0 (never played) to MAX_SCORE. */
export function atlasScore(cards: Readonly<Record<string, Card>>, countryId: string): number {
  return FACETS.reduce((sum, facet) => sum + facetBox(cards, countryId, facet), 0);
}

/**
 * How a country is painted, from 1 (just started) to 5 (mastered); null if
 * never played in this view. A single facet paints its box, with mastery
 * jumping to 5. All facets together paint the score in five bands, so a
 * country with every facet in the same box shares that box's tone.
 */
export type AtlasTone = null | 1 | 2 | 3 | 4 | 5;

export const MAX_TONE = 5;

/** Lowest score of each tone in the "all" view, tone 1 first. */
export const SCORE_BANDS = [1, 3, 5, 7, MAX_SCORE] as const;

export function atlasTone(cards: Readonly<Record<string, Card>>, countryId: string, view: AtlasView): AtlasTone {
  if (view !== "all") {
    const box = facetBox(cards, countryId, view);
    if (box === 0) return null;
    return box === MASTERED_BOX ? MAX_TONE : box;
  }
  const score = atlasScore(cards, countryId);
  if (score === 0) return null;
  return SCORE_BANDS.filter((min) => score >= min).length as AtlasTone;
}

/**
 * How the map paints a country: blank until it is discovered. One discovered
 * only in a daily climb has no card, and takes the first tone in the "all" view.
 */
export function paintTone(cards: Readonly<Record<string, Card>>, discovered: ReadonlySet<string>, countryId: string, view: AtlasView): AtlasTone {
  if (!discovered.has(countryId)) return null;
  return atlasTone(cards, countryId, view) ?? (view === "all" ? 1 : null);
}

export type FacetCount = { mastered: number; learning: number };

/** How many countries of the list are mastered, or being learned, in one facet. */
export function facetCount(cards: Readonly<Record<string, Card>>, countryIds: readonly string[], facet: Facet): FacetCount {
  const count = { mastered: 0, learning: 0 };
  for (const id of countryIds) {
    const state = facetState(cards, id, facet);
    if (state !== "unseen") count[state]++;
  }
  return count;
}

/** Countries with at least one card, and how many facets are mastered across all of them. */
export function atlasTotals(cards: Readonly<Record<string, Card>>, countryIds: readonly string[]) {
  let played = 0;
  let facetsMastered = 0;
  let countriesMastered = 0;
  for (const id of countryIds) {
    const states = FACETS.map((facet) => facetState(cards, id, facet));
    if (states.every((s) => s === "unseen")) continue;
    const mastered = states.filter((s) => s === "mastered").length;
    played++;
    facetsMastered += mastered;
    if (mastered === FACETS.length) countriesMastered++;
  }
  return { played, facetsMastered, countriesMastered };
}

export type DailyOutcome = "won" | "lost";

/**
 * How the player did when the country came up in a daily mode that trains
 * this facet; null if it never did or the round is unfinished. The latest
 * finished round wins if the country came up more than once.
 */
export function dailyOutcome(
  daily: Progress["daily"],
  countryId: string,
  facet: Facet,
): DailyOutcome | null {
  let outcome: DailyOutcome | null = null;
  let latest = -Infinity;
  for (const mode of Object.keys(MODE_FACET) as DailyMode[]) {
    if (MODE_FACET[mode] !== facet) continue;
    for (const [day, round] of Object.entries(daily[mode] ?? {})) {
      if (round.target !== countryId || round.status === "playing" || Number(day) < latest) continue;
      latest = Number(day);
      outcome = round.status;
    }
  }
  return outcome;
}
