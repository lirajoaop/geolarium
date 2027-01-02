import { compareEvents, type ProgressEvent } from "./events";
import { climbsByDay, rightAnswers, type PathDays } from "./path-days";
import type { Country } from "./types";

/**
 * The blank map of the atlas: a country stays blank until the player's first
 * right answer about it, in any facet or in a daily climb. Derived from the
 * event log, like cards, and from the days of the climb.
 */

/**
 * Countries discovered, in the order they were found. Legacy events count:
 * their history was not kept, but the player did play the country. The climbs
 * keep only their day, so their answers come after the events of that day.
 * A country the data no longer has is left out.
 */
export function discoveryOrder(events: readonly ProgressEvent[], climbs: PathDays, known: Pick<ReadonlySet<string>, "has">): string[] {
  const found = [
    ...[...events].sort(compareEvents).filter((event) => event.kind === "legacy" || event.correct),
    ...climbsByDay(climbs).flatMap(({ day, climb }) => rightAnswers(climb).map((countryId) => ({ day, countryId }))),
  ].sort((a, b) => a.day - b.day);
  return [...new Set(found.map(({ countryId }) => countryId).filter((id) => known.has(id)))];
}

/** Countries discovered but not yet shown unveiled, in discovery order. */
export function newlyDiscovered(order: readonly string[], revealed: ReadonlySet<string>): string[] {
  return order.filter((id) => !revealed.has(id));
}

/** How many countries of a group are discovered. */
export type Share = { found: number; total: number };

export type SubregionShare = Share & { subregion: string };
export type RegionShare = Share & { region: string; subregions: SubregionShare[] };

/** Discovered countries in the whole world, per region (continent) and per subregion. */
export function discoveryByRegion(
  countries: readonly Country[],
  discovered: ReadonlySet<string>,
): { world: Share; regions: RegionShare[] } {
  const world: Share = { found: 0, total: 0 };
  const regions = new Map<string, RegionShare>();
  for (const country of countries) {
    const found = discovered.has(country.id) ? 1 : 0;
    let region = regions.get(country.region);
    if (!region) {
      region = { region: country.region, found: 0, total: 0, subregions: [] };
      regions.set(country.region, region);
    }
    let subregion = region.subregions.find((s) => s.subregion === country.subregion);
    if (!subregion) {
      subregion = { subregion: country.subregion, found: 0, total: 0 };
      region.subregions.push(subregion);
    }
    for (const share of [world, region, subregion]) {
      share.found += found;
      share.total++;
    }
  }
  return { world, regions: [...regions.values()] };
}

/**
 * A share as a whole percentage: 0 only when nothing is found and 100 only
 * when everything is, so a first find never reads 0% nor a last gap 100%.
 */
export function sharePercent({ found, total }: Share): number {
  if (found === 0 || total === 0) return 0;
  if (found >= total) return 100;
  return Math.min(99, Math.max(1, Math.floor((found / total) * 100)));
}
