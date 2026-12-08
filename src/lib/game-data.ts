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

export const flagSrc = (country: Country) => `/flags/${country.iso2}.svg`;
