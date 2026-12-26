import { regionName, type Content } from "@/content";
import type { Country, Locale } from "@/engine/types";
import { flagSrc, getCountry } from "@/lib/game-data";
import { GLASS, TEXT_LINK } from "./styles";

/** Names of a country's languages or currencies, as one capitalized list ("—" when empty). */
export function factList(locale: Locale, items: { name: Record<Locale, string> }[]): string {
  const list = items.map((item) => item.name[locale]).join(", ");
  return list ? list.charAt(0).toLocaleUpperCase(locale) + list.slice(1) : "—";
}

/** One fact: a small label over its value. On a phone two share a line, unless it is `wide`. */
function Fact({ label, wide, children }: { label: string; wide?: boolean; children: React.ReactNode }) {
  return (
    <div className={`min-w-0 ${wide ? "max-split:col-span-2" : ""}`}>
      <dt className="text-[0.8125rem] text-muted">{label}</dt>
      <dd className="font-semibold">{children}</dd>
    </div>
  );
}

/** The fact sheet shown at the end of every round, win or lose. */
export function CountryCard({ country, locale, t }: { country: Country; locale: Locale; t: Content }) {
  const region = (name: string) => regionName(locale, name);
  const area = new Intl.NumberFormat(locale === "pt" ? "pt-BR" : "en").format(Math.round(country.areaKm2));
  const neighbours = country.borders.map((id) => getCountry(id).name[locale]).sort((a, b) => a.localeCompare(b, locale));
  /** A long list of languages is a tall column in half a phone. */
  const long = country.languages.length > 2;
  const wiki = `https://${t.fact.wiki}.wikipedia.org/wiki/${encodeURIComponent(country.name[locale].replace(/ /g, "_"))}`;

  return (
    <section className={`${GLASS} p-5 md:p-6`} aria-labelledby="fact-title">
      <div className="mb-4 flex items-center gap-4">
        {/* eslint-disable-next-line @next/next/no-img-element -- static SVG flags */}
        <img src={flagSrc(country)} alt="" width={72} height={54} className="h-auto w-[4.5rem] rounded-lg shadow-[0_0_0_1px_var(--line-strong)]" />
        <div>
          <p className="text-[0.875rem] text-muted">{t.fact.title}</p>
          <h2 id="fact-title" className="text-[1.5rem] leading-[1.1] font-semibold">{country.name[locale]}</h2>
        </div>
      </div>
      <dl className="mb-3 grid gap-x-4 gap-y-2.5 max-split:grid-cols-2 split:mb-4">
        <Fact label={t.fact.capital}>{country.capital[locale].join(", ") || "—"}</Fact>
        <Fact label={t.fact.area}>{area} km²</Fact>
        <Fact label={t.fact.region} wide>{country.subregion ? `${region(country.subregion)}, ${region(country.region)}` : region(country.region)}</Fact>
        <Fact label={t.fact.languages} wide={long}>{factList(locale, country.languages)}</Fact>
        <Fact label={t.fact.currencies} wide={long}>{factList(locale, country.currencies)}</Fact>
        <Fact label={t.fact.neighbours} wide>
          {neighbours.length ? neighbours.join(", ") : t.fact.noNeighbours}
          {/* On a line of its own, or it reads as if the last neighbour were the landlocked one. */}
          {country.landlocked && <span className="block font-normal text-muted">{t.fact.landlocked}</span>}
        </Fact>
      </dl>
      <a href={wiki} className={TEXT_LINK} target="_blank" rel="noreferrer">
        {t.fact.more}
      </a>
    </section>
  );
}
