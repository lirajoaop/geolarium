import { compareEvents, type ProgressEvent } from "./events";
import type { Country } from "./types";

/**
 * The fog over the atlas: a country stays veiled until the player's first
 * right answer about it, in any facet. Derived from the event log, like cards.
 */

/**
 * Countries out of the fog, in the order they came out. Legacy events count:
 * their history was not kept, but the player did play the country.
 */
export function discoveryOrder(events: readonly ProgressEvent[]): string[] {
  const found = new Set<string>();
  for (const event of [...events].sort(compareEvents)) {
    if (event.kind === "legacy" || event.correct) found.add(event.countryId);
  }
  return [...found];
}

/** Countries discovered but not yet shown unveiled, in discovery order. */
export function newlyDiscovered(order: readonly string[], revealed: ReadonlySet<string>): string[] {
  return order.filter((id) => !revealed.has(id));
}

/** How many countries of a group are out of the fog. */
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
