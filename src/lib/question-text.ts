import { CONTENT, regionName, type Content } from "@/content";
import { articleOf } from "@/data/articles";
import { densityOf, type Prompt, type Trait } from "@/engine/prompts";
import type { Country, Locale } from "@/engine/types";
import { getCountry } from "./game-data";
import { heightText } from "./metres";

/** The country's name as it goes in a sentence, with its article: "o Brasil", "the Netherlands". */
export function inSentence(country: Country, locale: Locale): string {
  const article = articleOf(country.id, locale);
  return article ? `${article} ${country.name[locale]}` : country.name[locale];
}

/** Copy looked up by a code of the data: a code without copy is a bug, not a blank in the question. */
function wording(copy: Record<string, string>, code: string): string {
  const text = copy[code];
  if (!text) throw new Error(`No wording for ${code}`);
  return text;
}

/** The question, as asked to the player. */
export function questionText({ kind, value }: Prompt, locale: Locale): string {
  const t: Content["path"] = CONTENT[locale].path;
  switch (kind) {
    case "language":
      return t.ask.language(wording(t.languages, value));
    case "currency":
      return t.ask.currency(wording(t.currencies, value));
    case "region":
      return t.ask.region(wording(t.regions, value));
    case "border":
    case "larger":
    case "populous":
    case "higher":
      return t.ask[kind](inSentence(getCountry(value), locale));
    case "landlocked":
    case "island":
      return t.ask[kind];
    case "trait":
      return wording(t.ask.trait, value);
  }
}

const formats = new Map<string, Intl.NumberFormat>();

/** A number as each language writes it. Each format is kept: making one takes far longer than using it. */
function written(n: number, locale: Locale, decimals = 0, useGrouping: "auto" | "always" = "auto"): string {
  const key = `${locale} ${decimals} ${useGrouping}`;
  let format = formats.get(key);
  if (!format) {
    format = new Intl.NumberFormat(CONTENT[locale].htmlLang, { maximumFractionDigits: decimals, useGrouping });
    formats.set(key, format);
  }
  return format.format(n);
}

/** A population in short words: "3.4 million". */
function inWords(population: number, decimals: number, locale: Locale): string {
  const { path } = CONTENT[locale];
  let scale = 0;
  const short = () => Number((population / 1000 ** scale).toFixed(decimals));
  while (short() >= 1000) scale++;
  const word = path.scales[scale][short() < 2 ? 0 : 1];
  return `${written(short(), locale, decimals)}${word && ` ${word}`}`;
}

/** Two populations in short words, with as many decimals, up to three, as it takes to tell them apart. */
function populations(mine: number, theirs: number, locale: Locale): [string, string] {
  for (let decimals = 1; ; decimals++) {
    const told: [string, string] = [inWords(mine, decimals, locale), inWords(theirs, decimals, locale)];
    if (told[0] !== told[1] || mine === theirs || decimals === 3) return told;
  }
}

/** Why a country lacks a trait. */
function whyNotTrait(trait: Trait, country: Country, locale: Locale): string {
  const { path } = CONTENT[locale];
  const t: Content["path"]["fact"] = path.fact;
  switch (trait) {
    case "one-neighbour":
    case "seven-neighbours":
      return t.neighbours(country.borders.length);
    case "three-languages":
      return t.officialLanguages;
    case "under-a-million":
      return t.inhabitants(inWords(country.population, 1, locale));
    case "crowded":
    case "sparse":
      return t.density(written(Math.round(densityOf(country)), locale));
    case "outnumbers-neighbours": {
      if (country.borders.length < 3) return t.neighbours(country.borders.length);
      const [largest] = country.borders.map(getCountry).sort((a, b) => b.population - a.population);
      return t.outnumbered(inSentence(largest, locale));
    }
    case "below-sea": {
      const metres = written(Math.abs(country.lowestM), locale, 3, "always");
      return t.lowest(metres === "0" ? null : path.metres(metres), country.lowestM < 0);
    }
  }
}

/** Over this many languages or currencies, a brief list names only the first ones and counts the rest. */
const LONG_LIST = 5;
const NAMED = 3;

/** Why a country was not right: what the data says of it on the question's subject. `brief` cuts a long list short. */
export function whyNot({ kind, value }: Prompt, country: Country, locale: Locale, brief = false): string {
  const { path } = CONTENT[locale];
  const t: Content["path"]["fact"] = path.fact;
  const list = (names: string[]) => {
    const told = brief && names.length > LONG_LIST ? [...names.slice(0, NAMED), t.more(names.length - NAMED)] : names;
    return new Intl.ListFormat(CONTENT[locale].htmlLang).format(told);
  };
  const area = (c: Country) => written(Math.round(c.areaKm2), locale);
  switch (kind) {
    case "language":
      return t.language(list(country.languages.map((l) => l.name[locale])));
    case "currency":
      // The one asked is among them: the country accepts it without it being its own.
      if (country.currencies.some((c) => c.code === value)) return t.foreignCurrencies;
      return t.currency(list(country.currencies.map((c) => c.name[locale])));
    case "region":
      // The game does not divide Europe in its questions.
      return t.region(regionName(locale, country.region === "Europe" ? country.region : country.subregion));
    case "border":
      return t.border;
    case "landlocked":
      return t.landlocked;
    case "island":
      return t.island(inSentence(getCountry(country.borders[0]), locale));
    case "larger":
      return t.larger(area(country), area(getCountry(value)));
    case "populous":
      return t.populous(...populations(country.population, getCountry(value).population, locale));
    case "higher":
      return t.higher(heightText(country.highestM, locale), heightText(getCountry(value).highestM, locale));
    case "trait":
      return whyNotTrait(value as Trait, country, locale);
  }
}
