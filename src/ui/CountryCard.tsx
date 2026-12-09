import type { Content } from "@/content";
import { REGION_PT } from "@/content";
import type { Country, Locale } from "@/engine/types";
import { flagSrc, getCountry } from "@/lib/game-data";

export function displayNames(locale: Locale, type: "language" | "currency", codes: string[]): string {
  const names = new Intl.DisplayNames([locale === "pt" ? "pt-BR" : "en"], { type, fallback: "code" });
  return codes.map((code) => {
    try {
      return names.of(code) ?? code;
    } catch {
      return code;
    }
  }).join(", ");
}

/** The fact sheet shown at the end of every round, win or lose. */
export function CountryCard({ country, locale, t }: { country: Country; locale: Locale; t: Content }) {
  const region = (name: string) => (locale === "pt" ? (REGION_PT[name] ?? name) : name);
  const area = new Intl.NumberFormat(locale === "pt" ? "pt-BR" : "en").format(Math.round(country.areaKm2));
  const neighbours = country.borders.map((id) => getCountry(id).name[locale]).sort((a, b) => a.localeCompare(b, locale));
  const wiki = `https://${t.fact.wiki}.wikipedia.org/wiki/${encodeURIComponent(country.name[locale].replace(/ /g, "_"))}`;
  const capitalize = (s: string) => s.charAt(0).toLocaleUpperCase(locale) + s.slice(1);

  return (
    <section className="fact-card" aria-labelledby="fact-title">
      <div className="fact-head">
        {/* eslint-disable-next-line @next/next/no-img-element -- static SVG flags */}
        <img src={flagSrc(country)} alt="" width={72} height={54} className="fact-flag" />
        <div>
          <p className="fact-kicker">{t.fact.title}</p>
          <h2 id="fact-title">{country.name[locale]}</h2>
        </div>
      </div>
      <dl className="fact-list">
        <div>
          <dt>{t.fact.capital}</dt>
          <dd>{country.capital.join(", ") || "—"}</dd>
        </div>
        <div>
          <dt>{t.fact.region}</dt>
          <dd>{country.subregion ? `${region(country.subregion)}, ${region(country.region)}` : region(country.region)}</dd>
        </div>
        <div>
          <dt>{t.fact.area}</dt>
          <dd>{area} km²</dd>
        </div>
        <div>
          <dt>{t.fact.languages}</dt>
          <dd>{capitalize(displayNames(locale, "language", country.languages))}</dd>
        </div>
        <div>
          <dt>{t.fact.currencies}</dt>
          <dd>{capitalize(displayNames(locale, "currency", country.currencies.map((c) => c.code))) || "—"}</dd>
        </div>
        <div>
          <dt>{t.fact.neighbours}</dt>
          <dd>
            {neighbours.length ? neighbours.join(", ") : t.fact.noNeighbours}
            {country.landlocked ? ` ${t.fact.landlocked}` : ""}
          </dd>
        </div>
      </dl>
      <a href={wiki} className="text-link" target="_blank" rel="noreferrer">
        {t.fact.more}
      </a>
    </section>
  );
}
