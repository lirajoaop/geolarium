import { regionName, type Content } from "@/content";
import { canTakeHint, hintsTaken, type Hint } from "@/engine/overtime";
import type { HintFact, Round } from "@/engine/round";
import { HINT_COST } from "@/engine/scoring";
import type { Country, Locale } from "@/engine/types";
import { currencyByCode, languageByCode } from "@/lib/game-data";
import { factList } from "./CountryCard";
import { BUTTON_QUIET } from "./styles";

/** A hint the daily server gave, by its facts: it names the codes, the browser names them in the player's language. */
function factValue(fact: HintFact | undefined, locale: Locale): string {
  if (!fact) return "—";
  const named = <T extends { name: Record<Locale, string> }>(codes: string[] | undefined, by: Map<string, T>) =>
    factList(locale, (codes ?? []).flatMap((code) => by.get(code) ?? []));
  switch (fact.kind) {
    case "region":
      return regionName(locale, fact.subregion ?? "");
    case "language":
      return named(fact.codes, languageByCode);
    case "currency":
      return named(fact.codes, currencyByCode);
    case "initial":
      return fact.initial?.[locale] ?? "—";
  }
}

function hintValue(hint: Hint, country: Country, locale: Locale): string {
  switch (hint) {
    case "region":
      return regionName(locale, country.subregion);
    case "language":
      return factList(locale, country.languages);
    case "currency":
      return factList(locale, country.currencies);
    case "initial":
      return country.name[locale].charAt(0).toLocaleUpperCase(locale);
  }
}

type Props = {
  round: Round;
  limit: number;
  /** The answer, when the browser knows it; else the hints come as `facts` from the daily server. */
  target: Country | null;
  facts?: HintFact[];
  locale: Locale;
  t: Content["overtime"];
  giveUpLabel: string;
  onHint: () => void | Promise<unknown>;
  onGiveUp: () => void | Promise<unknown>;
};

/** Past the guess limit: the hints taken so far, the next hint and giving up. */
export function OvertimePanel({ round, limit, target, facts, locale, t, giveUpLabel, onHint, onGiveUp }: Props) {
  const hints = hintsTaken(round);
  return (
    <section
      aria-labelledby="overtime-title"
      className="mt-4 mb-3 rounded-[1.25rem] border-2 border-line-strong bg-panel p-4"
    >
      <h2 id="overtime-title" className="font-display text-xl font-extrabold">
        ⏱️ {t.title}
      </h2>
      <p className="mt-1 text-[0.9375rem] text-muted">{t.body(limit)}</p>
      {hints.length > 0 && (
        <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[0.9375rem]">
          {hints.map((hint, i) => (
            <div key={hint} className="contents">
              <dt className="font-bold">{t.hints[hint]}</dt>
              <dd>{target ? hintValue(hint, target, locale) : factValue(facts?.[i], locale)}</dd>
            </div>
          ))}
        </dl>
      )}
      <div className="mt-3 flex flex-col gap-2">
        {canTakeHint(round, limit) ? (
          <button type="button" className={`${BUTTON_QUIET} w-full`} onClick={onHint}>
            {t.hint(HINT_COST)}
          </button>
        ) : (
          <p className="text-[0.9375rem] text-muted">{t.noHints}</p>
        )}
        <button type="button" className={`${BUTTON_QUIET} w-full`} onClick={onGiveUp}>
          {giveUpLabel}
        </button>
      </div>
    </section>
  );
}
