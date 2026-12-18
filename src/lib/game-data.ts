import countriesJson from "@/data/countries.json";
import distances from "@/data/distances.json";
import { EXTRA_ALIASES } from "@/data/aliases";
import { createDistanceLookup } from "@/engine/distance";
import { createCountrySearch } from "@/engine/search";
import type { Country } from "@/engine/types";

export const countries = countriesJson as Country[];
export const countryIds = distances.ids;
export const countryById = new Map(countries.map((c) => [c.id, c]));
/** By ISO numeric, the id world-atlas shapes carry. */
export const countryByNumeric = new Map(countries.map((c) => [c.numeric, c]));
export const km = createDistanceLookup(distances);
export const search = createCountrySearch(countries, EXTRA_ALIASES);

export function getCountry(id: string): Country {
  const country = countryById.get(id);
  if (!country) throw new Error(`Unknown country: ${id}`);
  return country;
}

/** Languages and currencies by code, to name what the daily server's hints list by code. */
export const languageByCode = new Map(countries.flatMap((c) => c.languages).map((l) => [l.code, l]));
export const currencyByCode = new Map(countries.flatMap((c) => c.currencies).map((c) => [c.code, c]));

export const flagSrc = (country: Country) => `/flags/${country.iso2}.svg`;

/** Countries this small are hard to see even when coloured: the globe adds a dot. */
const DOT_BELOW_KM2 = 2_500;
export const needsDot = (country: Country) => !country.onMap || country.areaKm2 < DOT_BELOW_KM2;

/** [longitude, latitude], the order d3-geo expects. */
export const lngLat = (country: Country): [number, number] => [country.latlng[1], country.latlng[0]];

/** Area that fills the globe comfortably at zoom 1; smaller countries zoom in, up to a limit. */
const FILL_AREA_KM2 = 4_000_000;
export const zoomToFit = (country: Country, max: number) =>
  Math.min(max, Math.max(1, Math.sqrt(FILL_AREA_KM2 / country.areaKm2)));
