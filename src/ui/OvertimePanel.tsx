import { REGION_PT, type Content } from "@/content";
import { canTakeHint, hintsTaken, type Hint } from "@/engine/overtime";
import type { Round } from "@/engine/round";
import { HINT_COST } from "@/engine/scoring";
import type { Country, Locale } from "@/engine/types";
import { displayNames } from "./CountryCard";
import { BUTTON_QUIET } from "./styles";

function hintValue(hint: Hint, country: Country, locale: Locale): string {
  const capitalize = (s: string) => s.charAt(0).toLocaleUpperCase(locale) + s.slice(1);
  switch (hint) {
    case "region":
      return locale === "pt" ? (REGION_PT[country.subregion] ?? country.subregion) : country.subregion;
    case "language":
      return capitalize(displayNames(locale, "language", country.languages)) || "—";
    case "currency":
      return capitalize(displayNames(locale, "currency", country.currencies.map((c) => c.code))) || "—";
    case "initial":
      return country.name[locale].charAt(0).toLocaleUpperCase(locale);
  }
}

type Props = {
  round: Round;
  limit: number;
  target: Country;
  locale: Locale;
  t: Content["overtime"];
  giveUpLabel: string;
  onHint: () => void;
  onGiveUp: () => void;
};

/** Past the guess limit: the hints taken so far, the next hint and giving up. */
export function OvertimePanel({ round, limit, target, locale, t, giveUpLabel, onHint, onGiveUp }: Props) {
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
          {hints.map((hint) => (
            <div key={hint} className="contents">
              <dt className="font-bold">{t.hints[hint]}</dt>
              <dd>{hintValue(hint, target, locale)}</dd>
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
