import type { Stamp } from "./events";
import { isDue, type Card } from "./leitner";
import { dailyTargets } from "./free-play";
import { appendEvent, cardKey, type Progress } from "./progress";
import { shuffle } from "./random";
import type { Country, Facet } from "./types";

/**
 * Playing from the atlas: tapping a country asks its flag or capital among
 * four choices, and "find on the globe" asks for a country drawn by the atlas.
 * An answer on a due or new card moves it like practice; on a card that is
 * not due yet it is only practice (see `isPracticeOnly` in `events.ts`).
 */

/** Facets asked with choices; location is asked by finding the country on the globe. */
export type ChoiceFacet = Extract<Facet, "flag" | "capital">;

export const CHOICE_FACETS: readonly ChoiceFacet[] = ["flag", "capital"];

export const CHOICE_COUNT = 4;

/** A country's capitals as one answer, e.g. "Pretória / Bloemfontein / Cidade do Cabo". */
export const capitalAnswer = (country: Country, locale: "pt" | "en") => country.capital[locale].join(" / ");

/**
 * The target and three other countries, in random order. The others come from
 * the same subregion first, then the same region, then anywhere, so the
 * choices are close enough to make the player think. A capital choice never
 * repeats the target's capital.
 */
export function choiceOptions(
  countries: readonly Country[],
  target: Country,
  facet: ChoiceFacet,
  rng: () => number,
): string[] {
  const others = countries.filter(
    (c) => c.id !== target.id && (facet !== "capital" || capitalAnswer(c, "en") !== capitalAnswer(target, "en")),
  );
  const tiers = [
    others.filter((c) => c.subregion === target.subregion),
    others.filter((c) => c.subregion !== target.subregion && c.region === target.region),
    others.filter((c) => c.region !== target.region),
  ];
  const picked = tiers.flatMap((tier) => shuffle(tier, rng)).slice(0, CHOICE_COUNT - 1);
  return shuffle([target.id, ...picked.map((c) => c.id)], rng);
}

/**
 * The country to find on the globe: never one of today's daily targets nor a
 * recent one (while others are left). Due location cards come first, lowest
 * box first; then countries whose location was never played; then any.
 */
export function pickFindTarget(
  ids: readonly string[],
  cards: Readonly<Record<string, Card>>,
  today: number,
  recent: readonly string[],
  rng: () => number,
): string {
  const daily = dailyTargets(ids, today);
  const allowed = ids.filter((id) => !daily.has(id));
  const fresh = allowed.filter((id) => !recent.includes(id));
  const pool = fresh.length ? fresh : allowed.length ? allowed : ids;
  const card = (id: string) => cards[cardKey(id, "location")];
  const due = pool.filter((id) => card(id) && isDue(card(id), today));
  const lowest = Math.min(...due.map((id) => card(id).box));
  const tiers = [due.filter((id) => card(id).box === lowest), pool.filter((id) => !card(id)), pool];
  const tier = tiers.find((t) => t.length > 0) ?? pool;
  return tier[Math.floor(rng() * tier.length)];
}

/** Records an answer given in the atlas. */
export function saveAtlasAnswer(
  progress: Progress,
  countryId: string,
  facet: Facet,
  correct: boolean,
  today: number,
  stamp: Stamp,
): Progress {
  return appendEvent(progress, { kind: "answer", ...stamp, day: today, countryId, facet, origin: "atlas", correct });
}
