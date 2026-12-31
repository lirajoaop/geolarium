import { CONTENT, regionName, type Content } from "@/content";
import { articleOf } from "@/data/articles";
import type { Prompt } from "@/engine/prompts";
import type { Country, Locale } from "@/engine/types";
import { getCountry } from "./game-data";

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
      return t.ask[kind](inSentence(getCountry(value), locale));
    case "landlocked":
    case "island":
      return t.ask[kind];
  }
}

/** Why a country was not right: what the data says of it on the question's subject. */
export function whyNot({ kind, value }: Prompt, country: Country, locale: Locale): string {
  const { path } = CONTENT[locale];
  const t: Content["path"]["fact"] = path.fact;
  const list = (names: string[]) => new Intl.ListFormat(CONTENT[locale].htmlLang).format(names);
  const area = (c: Country) => Math.round(c.areaKm2).toLocaleString(CONTENT[locale].htmlLang);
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
  }
}
