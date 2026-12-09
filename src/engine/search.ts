import type { Country, Locale } from "./types";

/** Lowercase, strip accents and punctuation: "Côte d'Ivoire" → "cote d ivoire". */
export function normalize(text: string): string {
  return text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

type Entry = { key: string; country: Country };

/** Suggestions finish a name the player already has in mind, they don't offer a menu of countries. */
const SUGGEST_MIN_CHARS = 3;
const SUGGEST_LIMIT = 3;

/**
 * Builds a guess matcher that accepts names in both languages, the dataset's
 * aliases and hand-written nicknames ("EUA", "Holanda").
 */
export function createCountrySearch(
  countries: readonly Country[],
  extraAliases: Readonly<Record<string, readonly string[]>> = {},
) {
  const entries: Entry[] = [];
  const exact = new Map<string, Country>();
  for (const country of countries) {
    const names = [
      country.name.pt,
      country.name.en,
      ...country.aliases,
      ...(extraAliases[country.id] ?? []),
    ];
    for (const name of names) {
      const key = normalize(name);
      if (!key || exact.has(key)) continue;
      exact.set(key, country);
      entries.push({ key, country });
    }
  }

  /** The country a guess names exactly, ignoring case and accents. */
  function find(query: string): Country | undefined {
    return exact.get(normalize(query));
  }

  /** Autocomplete: full-name prefix matches first, then word-prefix matches. */
  function suggest(query: string, locale: Locale, limit = SUGGEST_LIMIT): Country[] {
    const q = normalize(query);
    if (q.length < SUGGEST_MIN_CHARS) return [];
    const scored = new Map<string, { country: Country; rank: number }>();
    for (const { key, country } of entries) {
      const rank = key.startsWith(q) ? 0 : key.split(" ").some((w) => w.startsWith(q)) ? 1 : -1;
      if (rank < 0) continue;
      const current = scored.get(country.id);
      if (!current || rank < current.rank) scored.set(country.id, { country, rank });
    }
    return [...scored.values()]
      .sort((a, b) => a.rank - b.rank || a.country.name[locale].localeCompare(b.country.name[locale], locale))
      .slice(0, limit)
      .map((s) => s.country);
  }

  return { find, suggest };
}
