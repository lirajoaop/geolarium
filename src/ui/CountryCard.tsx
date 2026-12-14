import { regionName, type Content } from "@/content";
import { languageName } from "@/engine/languages";
import type { Country, Locale } from "@/engine/types";
import { flagSrc, getCountry } from "@/lib/game-data";
import { TEXT_LINK } from "./styles";

export function displayNames(locale: Locale, type: "language" | "currency", codes: string[]): string {
  if (type === "language") return codes.map((code) => languageName(code, locale)).join(", ");
  const names = new Intl.DisplayNames([locale === "pt" ? "pt-BR" : "en"], { type, fallback: "code" });
  return codes.map((code) => {
    try {
      return names.of(code) ?? code;
    } catch {
      return code;
    }
  }).join(", ");
}

/** One line of the fact sheet: a small label over its value. */
function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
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
  const wiki = `https://${t.fact.wiki}.wikipedia.org/wiki/${encodeURIComponent(country.name[locale].replace(/ /g, "_"))}`;
  const capitalize = (s: string) => s.charAt(0).toLocaleUpperCase(locale) + s.slice(1);

  return (
    <section className="mt-4 rounded-[1.25rem] bg-verdete-soft p-5" aria-labelledby="fact-title">
      <div className="mb-4 flex items-center gap-4">
        {/* eslint-disable-next-line @next/next/no-img-element -- static SVG flags */}
        <img src={flagSrc(country)} alt="" width={72} height={54} className="h-auto w-[4.5rem] rounded-md border border-line" />
        <div>
          <p className="text-[0.875rem] text-muted">{t.fact.title}</p>
          <h2 id="fact-title" className="text-[1.5rem] leading-[1.1] font-extrabold">{country.name[locale]}</h2>
        </div>
      </div>
      <dl className="mb-4 grid gap-2.5">
        <Fact label={t.fact.capital}>{country.capital[locale].join(", ") || "—"}</Fact>
        <Fact label={t.fact.region}>{country.subregion ? `${region(country.subregion)}, ${region(country.region)}` : region(country.region)}</Fact>
        <Fact label={t.fact.area}>{area} km²</Fact>
        <Fact label={t.fact.languages}>{capitalize(displayNames(locale, "language", country.languages))}</Fact>
        <Fact label={t.fact.currencies}>{capitalize(displayNames(locale, "currency", country.currencies.map((c) => c.code))) || "—"}</Fact>
        <Fact label={t.fact.neighbours}>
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
