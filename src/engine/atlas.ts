import { isMastered, type Card } from "./leitner";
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

/**
 * How a country is painted. null: never played in this view. 0: played,
 * nothing mastered yet. 1–3: how much is mastered; one facet mastered is
 * full strength when the view shows a single facet.
 */
export type AtlasTone = null | 0 | 1 | 2 | 3;

/** The tone of a country with every facet in view mastered. */
export const FULL_TONE = FACETS.length as Exclude<AtlasTone, null>;

export function atlasTone(cards: Readonly<Record<string, Card>>, countryId: string, view: AtlasView): AtlasTone {
  const facets = view === "all" ? FACETS : [view];
  const states = facets.map((facet) => facetState(cards, countryId, facet));
  if (states.every((s) => s === "unseen")) return null;
  const mastered = states.filter((s) => s === "mastered").length;
  if (view !== "all") return mastered ? FULL_TONE : 0;
  return mastered as AtlasTone;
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
    const tone = atlasTone(cards, id, "all");
    if (tone === null) continue;
    played++;
    facetsMastered += tone;
    if (tone === FACETS.length) countriesMastered++;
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
